import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Latch from "effect/Latch";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import { git } from "#src/client/git/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import {
	type Ask,
	type Cache,
	type Call,
	Outcome,
	type PromptCase,
	type Row,
	type TrialPolicy,
	casesFor,
	changedFiles,
	exitCodeOf,
	runCases,
	selected,
	standard,
	strict,
	workingTree,
} from "./run.ts";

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

const scripted =
	(replies: ReadonlyArray<Reply>): Ask<never> =>
	({ trial }) =>
		replies[trial] ?? Effect.never;

const folderWith = Effect.fn("folderWith")(function* (files: Readonly<Record<string, string>>) {
	const fs = yield* FileSystem.FileSystem;
	const root = yield* fs.makeTempDirectoryScoped();

	yield* Effect.forEach(Rec.toEntries(files), ([file, text]) => fs.writeFileString(`${root}/${file}`, text));

	return root;
});

const cacheIn = Effect.fn("cacheIn")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const dir = yield* fs.makeTempDirectoryScoped();

	return { dir: `${dir}/pi-cases`, model: "model", reads: true } satisfies Cache;
});

const resultsOf = (policy: TrialPolicy, replies: ReadonlyArray<Reply>) =>
	Effect.gen(function* () {
		const root = yield* folderWith({ "rules.md": "Rules.\n" });
		const ask = scripted(replies);
		const clock = yield* TestClock.make();
		const cache = yield* cacheIn();

		const running = runCases({ root, cases: [promptCase(["rules.md"])], sides: [workingTree], policy, ask, cache });
		const fiber = yield* running.pipe(Effect.provideService(Clock.Clock, clock), Effect.forkChild);
		const done = Effect.sync(() => fiber.pollUnsafe() !== undefined);

		yield* clock.adjust("10 seconds").pipe(Effect.andThen(done), eventually("20 seconds"));

		const rows = yield* Fiber.join(fiber);

		return Arr.map(rows, ({ result }) => result);
	});

const answer = (reply: string): Reply => Effect.succeed(reply);

const failed: Reply = Effect.fail({ message: "network down" });

const hung: Reply = Effect.never;

const recordingAsk =
	(prompts: Ref.Ref<ReadonlyArray<string>>): Ask<never> =>
	({ systemPrompt }) =>
		prompts.pipe(
			Ref.update(Arr.append(systemPrompt)),
			Effect.as(Str.includes("Give the reason")(systemPrompt) ? "B" : "A"),
		);

const row = (side: Row["side"], result: Row["result"]): Row => ({
	promptCase: promptCase(["a.md"]),
	side,
	outcomes: [],
	result,
});

test("by default a case passes with three right answers of three and fails with two", () =>
	inTest(
		Effect.gen(function* () {
			const threeRight = yield* resultsOf(standard, Arr.map(["**B**", "B\nwhy", "B"], answer));
			const twoRight = yield* resultsOf(standard, Arr.map(["B", "A", "B"], answer));

			expect([threeRight, twoRight]).toEqual([["pass"], ["fail"]]);
		}),
	));

test("under the strict policy a case passes with four right answers of five and fails with three", () =>
	inTest(
		Effect.gen(function* () {
			const fourRight = yield* resultsOf(strict, Arr.map(["**B**", "B", "B\nwhy", "A", "B"], answer));
			const threeRight = yield* resultsOf(strict, Arr.map(["B", "A", "B", "A", "B"], answer));

			expect([fourRight, threeRight]).toEqual([["pass"], ["fail"]]);
		}),
	));

test("a call that fails or outlasts its timeout gives no answer, which errors a case only when it could change the result", () =>
	inTest(
		Effect.gen(function* () {
			const couldPass = yield* resultsOf(strict, [answer("B"), answer("B"), answer("B"), failed, hung]);
			const oneShort = yield* resultsOf(strict, [answer("B"), answer("B"), answer("B"), answer("A"), failed]);
			const passed = yield* resultsOf(strict, [answer("B"), answer("B"), answer("B"), answer("B"), hung]);
			const failedAnyway = yield* resultsOf(strict, [answer("B"), answer("A"), answer("A"), failed, hung]);
			const standardCouldPass = yield* resultsOf(standard, [answer("B"), answer("B"), hung]);
			const standardFailed = yield* resultsOf(standard, [answer("B"), answer("A"), failed]);

			expect([couldPass, oneShort, passed, failedAnyway, standardCouldPass, standardFailed]).toEqual([
				["errored"],
				["errored"],
				["pass"],
				["fail"],
				["errored"],
				["fail"],
			]);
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
				policy: standard,
				ask: recordingAsk(prompts),
				cache: yield* cacheIn(),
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
			const cache = yield* cacheIn();

			const run = (ref: string) =>
				runCases({
					root,
					cases: [promptCase(["rules.md", "new.md"])],
					sides: [{ kind: "ref", ref }],
					policy: standard,
					ask: recordingAsk(prompts),
					cache,
				});

			const rows = yield* run("HEAD");
			const stopped = yield* Effect.flip(run("no-such-ref"));
			const received = yield* Ref.get(prompts);

			expect(Arr.map(rows, ({ result }) => result)).toEqual(["fail"]);
			expect(Arr.dedupe(received)).toEqual(["Skip the reason.\n\n\n"]);
			expect(stopped._tag).toBe("GitError");
		}),
	));

const sourcesOf = (rows: ReadonlyArray<Row>) =>
	Arr.flatMap(rows, ({ outcomes }) =>
		Arr.map(outcomes, Outcome.$match({ Answer: ({ letter, source }) => `${letter} ${source}`, NoAnswer: () => "-" })),
	);

const countingAsk =
	(calls: Ref.Ref<ReadonlyArray<Call>>, reply: (call: Call) => Reply): Ask<never> =>
	(call) =>
		calls.pipe(Ref.update(Arr.append(call)), Effect.andThen(reply(call)));

const startedAtOnce = ({
	calls,
	until,
	options,
}: {
	readonly calls: number;
	readonly until: number;
	readonly options: { readonly concurrency?: number };
}) =>
	Effect.gen(function* () {
		const root = yield* folderWith({ "rules.md": "Rules.\n" });
		const started = yield* Ref.make(0);
		const release = yield* Latch.make();

		const ask: Ask<never> = () =>
			Ref.update(started, Num.increment).pipe(Effect.andThen(Latch.await(release)), Effect.as("B"));

		const fiber = yield* runCases({
			root,
			cases: [promptCase(["rules.md"])],
			sides: [workingTree],
			policy: { trials: calls, passAt: calls },
			ask,
			cache: yield* cacheIn(),
			...options,
		}).pipe(Effect.forkChild);

		yield* Ref.get(started).pipe(Effect.map(Num.isGreaterThanOrEqualTo(until)), eventually("5 seconds"));

		const atOnce = yield* Ref.get(started);

		yield* Latch.open(release);
		yield* Fiber.join(fiber);

		return atOnce;
	});

test("a run asks at most 40 calls at once by default, or as many as its concurrency", () =>
	inTest(
		Effect.gen(function* () {
			const byDefault = yield* startedAtOnce({ calls: 45, until: 40, options: {} });
			const six = yield* startedAtOnce({ calls: 10, until: 6, options: { concurrency: 6 } });

			expect([byDefault, six]).toEqual([40, 6]);
		}),
	));

test("a reply answers with its first letter, bold or followed by a stop, and an empty reply gives no answer", () =>
	inTest(
		Effect.gen(function* () {
			const root = yield* folderWith({ "rules.md": "Rules.\n" });

			const run = (replies: ReadonlyArray<string>) =>
				Effect.flatMap(cacheIn(), (cache) =>
					runCases({
						root,
						cases: [promptCase(["rules.md"])],
						sides: [workingTree],
						policy: standard,
						ask: scripted(Arr.map(replies, answer)),
						cache,
					}),
				);

			const lettered = yield* run(["B", "**B**", "B."]);
			const empty = yield* run(["", "B", "B"]);

			expect([sourcesOf(lettered), sourcesOf(empty)]).toEqual([
				["B live", "B live", "B live"],
				["-", "B live", "B live"],
			]);
		}),
	));

test("an empty cache entry, as a run killed mid-write leaves, misses the cache and the trial asks again", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* folderWith({ "rules.md": "Rules.\n" });
			const cache = yield* cacheIn();
			const calls = yield* Ref.make<ReadonlyArray<Call>>([]);
			const ask = countingAsk(calls, () => answer("B"));

			const run = runCases({
				root,
				cases: [promptCase(["rules.md"])],
				sides: [workingTree],
				policy: standard,
				ask,
				cache,
			});

			yield* run;

			const entries = yield* fs.readDirectory(cache.dir);

			yield* Effect.forEach(entries, (entry) => fs.writeFileString(`${cache.dir}/${entry}`, ""));

			const rerun = yield* run;

			expect(entries.length).toBe(3);
			expect(sourcesOf(rerun)).toEqual(["B live", "B live", "B live"]);
			expect((yield* Ref.get(calls)).length).toBe(6);
		}),
	));

test("a rerun on the same text, model and trial reads every trial from the cache and asks nothing", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* folderWith({ "rules.md": "Rules.\n" });
			const cache = yield* cacheIn();
			const calls = yield* Ref.make<ReadonlyArray<Call>>([]);
			const ask = countingAsk(calls, ({ trial }) => answer(trial === 0 ? "A" : "B"));

			const run = runCases({
				root,
				cases: [promptCase(["rules.md"])],
				sides: [workingTree],
				policy: standard,
				ask,
				cache,
			});

			const first = yield* run;
			const second = yield* run;
			const asked = yield* Ref.get(calls);
			const entries = yield* fs.readDirectory(cache.dir);

			expect([sourcesOf(first), sourcesOf(second)]).toEqual([
				["A live", "B live", "B live"],
				["A cache", "B cache", "B cache"],
			]);
			expect(
				Arr.sort(
					Arr.map(asked, ({ trial }) => trial),
					Order.Number,
				),
			).toEqual([0, 1, 2]);
			expect(entries.length).toBe(3);
		}),
	));

test("a changed system prompt, trial index or model misses the cache", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* folderWith({ "rules.md": "Rules.\n" });
			const cache = yield* cacheIn();
			const calls = yield* Ref.make<ReadonlyArray<Call>>([]);
			const ask = countingAsk(calls, () => answer("B"));

			const run = (policy: TrialPolicy, model: string) =>
				runCases({
					root,
					cases: [promptCase(["rules.md"])],
					sides: [workingTree],
					policy,
					ask,
					cache: { ...cache, model },
				});

			yield* run(standard, "model");
			const moreTrials = yield* run(strict, "model");

			yield* fs.writeFileString(`${root}/rules.md`, "Changed rules.\n");
			const changedPrompt = yield* run(standard, "model");
			const otherModel = yield* run(standard, "other model");

			expect([sourcesOf(moreTrials), sourcesOf(changedPrompt), sourcesOf(otherModel)]).toEqual([
				["B cache", "B cache", "B cache", "B live", "B live"],
				["B live", "B live", "B live"],
				["B live", "B live", "B live"],
			]);
			expect((yield* Ref.get(calls)).length).toBe(3 + 2 + 3 + 3);
		}),
	));

test("a fresh run asks again for every trial and overwrites what the cache holds", () =>
	inTest(
		Effect.gen(function* () {
			const root = yield* folderWith({ "rules.md": "Rules.\n" });
			const cache = yield* cacheIn();
			const letter = yield* Ref.make("A");
			const ask: Ask<never> = () => Ref.get(letter);

			const run = (reads: boolean) =>
				runCases({
					root,
					cases: [promptCase(["rules.md"])],
					sides: [workingTree],
					policy: standard,
					ask,
					cache: { ...cache, reads },
				});

			yield* run(true);
			yield* Ref.set(letter, "B");
			const fresh = yield* run(false);
			const cached = yield* run(true);

			expect([sourcesOf(fresh), sourcesOf(cached)]).toEqual([
				["B live", "B live", "B live"],
				["B cache", "B cache", "B cache"],
			]);
		}),
	));

test("a trial that fails or gives no letter is never cached", () =>
	inTest(
		Effect.gen(function* () {
			const root = yield* folderWith({ "rules.md": "Rules.\n" });
			const cache = yield* cacheIn();
			const calls = yield* Ref.make<ReadonlyArray<Call>>([]);
			const ask = countingAsk(calls, ({ trial }) => [failed, answer(""), answer("B")][trial] ?? failed);

			const run = runCases({
				root,
				cases: [promptCase(["rules.md"])],
				sides: [workingTree],
				policy: standard,
				ask,
				cache,
			});

			yield* run;
			const second = yield* run;
			const asked = yield* Ref.get(calls);

			expect(sourcesOf(second)).toEqual(["-", "-", "B cache"]);
			expect(
				Arr.sort(
					Arr.map(asked, ({ trial }) => trial),
					Order.Number,
				),
			).toEqual([0, 0, 1, 1, 2]);
		}),
	));

test("naming prompt files selects the cases whose context holds one of them, and naming none selects none", () => {
	const playbook = promptCase(["agent/playbooks/a.md"]);
	const principles = promptCase(["agent/principles/b.md", "agent/principles/c.md"]);
	const cases = [playbook, principles];

	expect(selected({ cases, files: ["agent/principles/c.md"] })).toEqual([principles]);
	expect(selected({ cases, files: [] })).toEqual([]);
});

test("a file committed or left untracked since the base counts as changed, and an unchanged file does not", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* committed({ "kept.md": "Kept.\n", "edited.md": "Old.\n" });
			const inRepo = (...args: ReadonlyArray<string>) => git({ args: ["-C", root, ...args] });

			yield* inRepo("branch", "base");
			yield* fs.writeFileString(`${root}/edited.md`, "New.\n");
			yield* inRepo(
				"-c",
				"user.name=t",
				"-c",
				"user.email=t@t",
				"-c",
				"commit.gpgsign=false",
				"commit",
				"-qam",
				"edit",
			);
			yield* fs.writeFileString(`${root}/untracked.md`, "Untracked.\n");

			const changed = yield* changedFiles({ root, base: "base" });

			expect(Arr.sort(changed, Str.Order)).toEqual(["edited.md", "untracked.md"]);
		}),
	));

test("the changed selection picks the cases on changed files, and all picks every case", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* committed({ "kept.md": "Kept.\n", "edited.md": "Old.\n" });
			const onKept = promptCase(["kept.md"]);
			const onEdited = promptCase(["kept.md", "edited.md"]);
			const cases = [onKept, onEdited];

			yield* fs.writeFileString(`${root}/edited.md`, "New.\n");

			const changed = yield* casesFor({ root, cases, selection: { kind: "changed", base: "HEAD" } });
			const all = yield* casesFor({ root, cases, selection: { kind: "all" } });

			expect([changed, all]).toEqual([[onEdited], cases]);
		}),
	));

test("the exit code follows the working-tree rows: 1 when one fails, else 2 when one errored", () => {
	const base = { kind: "ref", ref: "main" } as const;

	expect(exitCodeOf([row(base, "fail"), row(workingTree, "pass")])).toBe(0);
	expect(exitCodeOf([row(base, "pass"), row(workingTree, "errored")])).toBe(2);
	expect(exitCodeOf([row(workingTree, "errored"), row(workingTree, "fail")])).toBe(1);
});
