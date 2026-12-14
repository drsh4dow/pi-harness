import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { type PiCall, piCallOf } from "./translate.ts";

test("run_command becomes pi's bash call", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const call: PiCall = { toolName: "bash", input: { command: "echo hello" } };

			const translated = yield* piCallOf({
				args: { CommandLine: "echo hello", Cwd: "/home/u/work" },
				id: "call_3",
				name: "run_command",
			});

			expect(translated).toEqual(Option.some(call));
		}),
	));

test.each([
	{ name: "search_web", args: { query: "effect schema" } },
	{ name: "read_file", args: { Path: "/home/u/work/notes.md" } },
	{ name: "write_file", args: { Content: "one two three", Overwrite: true, Path: "/home/u/work/new.txt" } },
	{ name: "edit_file", args: { Path: "/home/u/work/new.txt", Replacement: "TWO", Target: "two" } },
])("$name, a tool no pi policy gates, translates to nothing", ({ name, args }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const translated = yield* piCallOf({ id: "call_1", name, args });

			expect(translated).toEqual(Option.none());
		}),
	),
);

test("a run_command call whose args do not decode fails, so the hook can refuse it", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(piCallOf({ id: "call_1", name: "run_command", args: { CommandLine: 42 } }));

			expect(failure._tag).toBe("SchemaError");
		}),
	));
