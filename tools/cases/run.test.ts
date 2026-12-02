import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import { git } from "#src/client/git/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { type Ask, exitCodeOf, type PromptCase, type Row, runCases, selected, workingTree } from "./run.ts";

type Reply = Effect.Effect<string, { readonly message: string }>;

const inTest = <Value, Failure>(
	effect: Effect.Effect<Value, Failure, FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner | Scope.Scope>,
) => effect.pipe(Effect.scoped, Effect.provide(NodeServices.layer), Effect.runPromise);

const promptCase = (context: PromptCase["context"]): PromptCase => ({
	name: Arr.join(context, "+"),
	context,
	question: "Which line do you write?",
	right: "B",
});

const scripted = (replies: ReadonlyArray<Reply>) =>
	Effect.map(
		Ref.make(0),
		(calls): Ask<never> =>
			() =>
				Effect.flatMap(
					Ref.getAndUpdate(calls, (count) => count + 1),
					(count) => replies[count] ?? Effect.never,
				),
	);

const folderWith = Effect.fn("folderWith")(function* (files: Readonly<Record<string, string>>) {
	const fs = yield* FileSystem.FileSystem;
	const root = yield* fs.makeTempDirectoryScoped();

	yield* Effect.forEach(Rec.toEntries(files), ([file, text]) => fs.writeFileString(`${root}/${file}`, text), {
		concurrency: 1,
	});

	return root;
});

const resultsOf = (replies: ReadonlyArray<Reply>) =>
	Effect.gen(function* () {
		const root = yield* folderWith({ "rules.md": "Rules.\n" });
		const ask = yield* scripted(replies);
		const clock = yield* TestClock.make();

		const running = runCases({ root, cases: [promptCase(["rules.md"])], sides: [workingTree], ask });
		const fiber = yield* Effect.forkChild(Effect.provideService(running, Clock.Clock, clock));
		const done = Effect.sync(() => fiber.pollUnsafe() !== undefined);

		yield* eventually(Effect.andThen(clock.adjust("10 seconds"), done), "20 seconds");

		const rows = yield* Fiber.join(fiber);

		return Arr.map(rows, ({ result }) => result);
	});

const answer = (reply: string): Reply => Effect.succeed(reply);

const failed: Reply = Effect.fail({ message: "network down" });

const hung: Reply = Effect.never;

const recordingAsk =
	(prompts: Ref.Ref<ReadonlyArray<string>>): Ask<never> =>
	({ systemPrompt }) =>
		Effect.as(
			Ref.update(prompts, Arr.append(systemPrompt)),
			Str.includes("Give the reason")(systemPrompt) ? "B" : "A",
		);

const row = (side: Row["side"], result: Row["result"]): Row => ({
	promptCase: promptCase(["a.md"]),
	side,
	outcomes: [],
	result,
});

test("a case passes with four right answers of five and fails with three", () =>
	inTest(
		Effect.gen(function* () {
			const fourRight = yield* resultsOf(Arr.map(["**B**", "B", "B\nwhy", "A", "B"], answer));
			const threeRight = yield* resultsOf(Arr.map(["B", "A", "B", "A", "B"], answer));

			expect([fourRight, threeRight]).toEqual([["pass"], ["fail"]]);
		}),
	));

test("a call that fails or outlasts its timeout gives no answer, which errors a case only when it could change the result", () =>
	inTest(
		Effect.gen(function* () {
			const couldPass = yield* resultsOf([answer("B"), answer("B"), answer("B"), failed, hung]);
			const oneShort = yield* resultsOf([answer("B"), answer("B"), answer("B"), answer("A"), failed]);
			const passed = yield* resultsOf([answer("B"), answer("B"), answer("B"), answer("B"), hung]);
			const failedAnyway = yield* resultsOf([answer("B"), answer("A"), answer("A"), failed, hung]);

			expect([couldPass, oneShort, passed, failedAnyway]).toEqual([["errored"], ["errored"], ["pass"], ["fail"]]);
		}),
	));

const committed = Effect.fn("committed")(function* (files: Readonly<Record<string, string>>) {
	const root = yield* folderWith(files);
	const inRepo = (...args: ReadonlyArray<string>) => git({ args: ["-C", root, ...args] });

	yield* inRepo("init", "-q");
	yield* inRepo("add", ".");
	yield* inRepo("-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-qm", "rules");

	return root;
});

test("with a base ref, a case reads its context files in order at the ref and in the working tree", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* committed({ "rules.md": "Skip the reason.\n", "extra.md": "Extra.\n" });

			yield* fs.writeFileString(`${root}/rules.md`, "Give the reason.\n");

			const prompts = yield* Ref.make<ReadonlyArray<string>>([]);

			const rows = yield* runCases({
				root,
				cases: [promptCase(["rules.md", "extra.md"])],
				sides: [{ kind: "ref", ref: "HEAD" }, workingTree],
				ask: recordingAsk(prompts),
			});

			const received = yield* Ref.get(prompts);

			expect(Arr.map(rows, ({ side, result }) => [side.kind, result])).toEqual([
				["ref", "fail"],
				["working tree", "pass"],
			]);
			expect(Arr.sort(Arr.dedupe(received), Str.Order)).toEqual([
				"Give the reason.\n\n\nExtra.\n",
				"Skip the reason.\n\n\nExtra.\n",
			]);
		}),
	));

test("a context file added after the base ref reads as empty at the ref, and a ref that does not exist stops the run", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* committed({ "rules.md": "Skip the reason.\n" });

			yield* fs.writeFileString(`${root}/new.md`, "Give the reason.\n");

			const prompts = yield* Ref.make<ReadonlyArray<string>>([]);

			const run = (ref: string) =>
				runCases({
					root,
					cases: [promptCase(["rules.md", "new.md"])],
					sides: [{ kind: "ref", ref }],
					ask: recordingAsk(prompts),
				});

			const rows = yield* run("HEAD");
			const stopped = yield* Effect.flip(run("no-such-ref"));
			const received = yield* Ref.get(prompts);

			expect(Arr.map(rows, ({ result }) => result)).toEqual(["fail"]);
			expect(Arr.dedupe(received)).toEqual(["Skip the reason.\n\n\n"]);
			expect(stopped._tag).toBe("GitError");
		}),
	));

test("naming prompt files selects the cases whose context holds one of them, and naming none selects all", () => {
	const playbook = promptCase(["agent/playbooks/a.md"]);
	const principles = promptCase(["agent/principles/b.md", "agent/principles/c.md"]);
	const cases = [playbook, principles];

	expect(selected({ cases, files: ["agent/principles/c.md"] })).toEqual([principles]);
	expect(selected({ cases, files: [] })).toEqual(cases);
});

test("the exit code follows the working-tree rows: 1 when one fails, else 2 when one errored", () => {
	const base = { kind: "ref", ref: "main" } as const;

	expect(exitCodeOf([row(base, "fail"), row(workingTree, "pass")])).toBe(0);
	expect(exitCodeOf([row(base, "pass"), row(workingTree, "errored")])).toBe(2);
	expect(exitCodeOf([row(workingTree, "errored"), row(workingTree, "fail")])).toBe(1);
});
