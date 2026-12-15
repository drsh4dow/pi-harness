import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";

import { isAlive } from "#devtools/testing/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { askNeon, neonIdentity } from "./neon.ts";
import { astraIdentity, opusIdentity } from "./pi.ts";
import { type Ask, Outcome, type Row, runCases, standard, workingTree } from "./run.ts";

const inTest = <Value, Failure>(
	effect: Effect.Effect<Value, Failure, FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner | Scope.Scope>,
) => effect.pipe(Effect.scoped, Effect.provide(NodeServices.layer), Effect.runPromise);

const call = {
	systemPrompt: "Rules of the house.\nPrefer the short answer.",
	question: "Which line do you write?\n\nAnswer with one letter only.",
	trial: 0,
};

const errorPayload = '{"conversation_id":"","status":"ERROR","response":"","error":"You are not logged in."}';

const fakeAgy = Effect.fn("fakeAgy")(function* (reply: string) {
	const fs = yield* FileSystem.FileSystem;
	const dir = yield* fs.makeTempDirectoryScoped();
	const command = `${dir}/agy`;

	const script = [
		"#!/bin/sh",
		`printf '%s\\0' "$@" > '${dir}/args'`,
		`cat "$HOME/.gemini/config/agents/pi-case.md" > '${dir}/agent.md'`,
		`printf '%s' "$HOME" > '${dir}/home'`,
		`pwd > '${dir}/cwd'`,
		reply,
	];

	yield* fs.writeFileString(command, Arr.join(script, "\n"));
	yield* fs.chmod(command, 0o755);

	const seen = Effect.all({
		args: Effect.map(fs.readFileString(`${dir}/args`), (args) => Arr.dropRight(Str.split(args, "\0"), 1)),
		agentFile: fs.readFileString(`${dir}/agent.md`),
		home: fs.readFileString(`${dir}/home`),
		cwd: Effect.map(fs.readFileString(`${dir}/cwd`), Str.trim),
	});

	return { ask: yield* askNeon({ command }), seen };
});

const printed = (payload: string) => `printf '%s\\n' '${payload}'`;

test("the system prompt is the body of the pi-case agent file and the question goes only through --print", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const agy = yield* fakeAgy(printed(String.raw`{"conversation_id":"c","status":"SUCCESS","response":"B\n"}`));

			const reply = yield* agy.ask(call);
			const { args, agentFile, home, cwd } = yield* agy.seen;
			const homeLeft = yield* fs.exists(home);

			expect(reply).toBe("B");
			expect(agentFile).toBe(
				"---\nname: pi-case\ndescription: Answer the supplied multiple choice question.\nmainAgent: true\nsubagent: false\ntools: []\n---\nRules of the house.\nPrefer the short answer.",
			);
			expect(args).toEqual([
				"--agent",
				"pi-case",
				"--model",
				"gemini-4-neon-low",
				"--disable-slash-commands",
				"--output-format",
				"json",
				"--print-timeout",
				"25s",
				"--print",
				call.question,
			]);
			expect(Str.endsWith("/cwd")(cwd)).toBe(true);
			expect(homeLeft).toBe(false);
		}),
	));

test("a JSON error payload with no stderr fails with the payload, on a non-zero exit or a zero one", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const exited = yield* fakeAgy(`${printed(errorPayload)}\nexit 1`);
			const succeeded = yield* fakeAgy(printed(errorPayload));

			const failures = yield* Effect.forEach([exited, succeeded], ({ ask }) => Effect.flip(ask(call)));
			const homes = yield* Effect.forEach([exited, succeeded], ({ seen }) => Effect.map(seen, ({ home }) => home));
			const homesLeft = yield* Effect.forEach(homes, (home) => fs.exists(home));

			expect(Arr.map(failures, ({ message }) => message)).toEqual([errorPayload, errorPayload]);
			expect(homesLeft).toEqual([false, false]);
		}),
	));

test("a zero exit with plain text on stdout fails with that text, trimmed", () =>
	inTest(
		Effect.gen(function* () {
			const agy = yield* fakeAgy(String.raw`printf '  Please log in to continue.\n'`);

			const failure = yield* Effect.flip(agy.ask(call));

			expect(failure).toEqual({ message: "Please log in to continue." });
		}),
	));

test("a non-zero exit fails with its stderr", () =>
	inTest(
		Effect.gen(function* () {
			const agy = yield* fakeAgy("echo 'agy: no network' >&2\nexit 3");

			const failure = yield* Effect.flip(agy.ask(call));

			expect(failure.message).toBe("agy: no network");
		}),
	));

const opus: Ask<never> = () => Effect.succeed("A");

const lettersOf = (rows: ReadonlyArray<Row>) =>
	Arr.flatMap(rows, ({ outcomes }) =>
		Arr.map(outcomes, Outcome.$match({ Answer: ({ letter, source }) => `${letter} ${source}`, NoAnswer: () => "-" })),
	);

test("Neon, Opus and Astra answers to the same call sit under different cache keys", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* fs.makeTempDirectoryScoped();
			const dir = `${yield* fs.makeTempDirectoryScoped()}/pi-cases`;
			const neon = yield* fakeAgy(printed('{"conversation_id":"c","status":"SUCCESS","response":"B"}'));

			yield* fs.writeFileString(`${root}/rules.md`, "Rules.\n");

			const run = <Requirements>(ask: Ask<Requirements>, model: string) =>
				runCases({
					root,
					cases: [{ name: "rules", context: ["rules.md"], question: "Which line?", right: "A" }],
					sides: [workingTree],
					policy: standard,
					ask,
					cache: { dir, model, reads: true },
				});

			const opusFirst = yield* run(opus, opusIdentity);
			const neonAfter = yield* run(neon.ask, neonIdentity);
			const astraAfter = yield* run(() => Effect.succeed("C"), astraIdentity);
			const opusAgain = yield* run(opus, opusIdentity);

			expect(Arr.map([opusFirst, neonAfter, astraAfter, opusAgain], lettersOf)).toEqual([
				["A live", "A live", "A live"],
				["B live", "B live", "B live"],
				["C live", "C live", "C live"],
				["A cache", "A cache", "A cache"],
			]);
		}),
	));

test("interrupting a call ends a child that ignores SIGTERM and cleans up its temp home", () =>
	inTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();
			const pidFile = `${dir}/pid`;

			const agy = yield* fakeAgy(
				`trap '' TERM\nprintf '%s' "$$" > '${pidFile}.part' && mv '${pidFile}.part' '${pidFile}'\nexec sleep 60`,
			);

			const running = yield* Effect.forkChild(agy.ask(call));

			yield* eventually(fs.exists(pidFile), "5 seconds");

			const pid = yield* Effect.map(fs.readFileString(pidFile), Number);
			const { home } = yield* agy.seen;

			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					if (isAlive(pid)) {
						process.kill(pid, "SIGKILL");
					}
				}),
			);
			yield* Fiber.interrupt(running);

			const homeLeft = yield* fs.exists(home);

			expect(isAlive(pid)).toBe(false);
			expect(homeLeft).toBe(false);
		}),
	));
