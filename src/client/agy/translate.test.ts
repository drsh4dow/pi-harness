import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { PreToolUseInput } from "./hook.ts";
import { type PiCall, piCallOf } from "./translate.ts";

const recorded: ReadonlyArray<{ readonly toolCall: PreToolUseInput["toolCall"]; readonly call: PiCall }> = [
	{
		toolCall: {
			args: { Content: "one two three", Overwrite: true, Path: "/home/u/work/new.txt" },
			id: "call_11637902118949562670",
			name: "write_file",
		},
		call: { toolName: "write", input: { path: "/home/u/work/new.txt", content: "one two three" } },
	},
	{
		toolCall: {
			args: { Path: "/home/u/work/new.txt", Replacement: "TWO", Target: "two" },
			id: "call_9199361002730182149",
			name: "edit_file",
		},
		call: { toolName: "edit", input: { path: "/home/u/work/new.txt", edits: [{ oldText: "two", newText: "TWO" }] } },
	},
	{
		toolCall: { args: { Path: "/home/u/work/notes.md" }, id: "call_10750277213336443359", name: "read_file" },
		call: { toolName: "read", input: { path: "/home/u/work/notes.md" } },
	},
];

test.each(recorded)("a recorded agy $toolCall.name call becomes pi's $call.toolName call", ({ toolCall, call }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const translated = yield* piCallOf(toolCall);

			expect(translated).toEqual(Option.some(call));
		}),
	),
);

test("a tool no pi policy knows translates to nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const translated = yield* piCallOf({ id: "call_1", name: "search_web", args: { query: "effect schema" } });

			expect(translated).toEqual(Option.none());
		}),
	));

test.each([
	{ name: "write_file", args: { Content: "no path" } },
	{ name: "run_command", args: { CommandLine: 42 } },
	{ name: "edit_file", args: { Path: "/home/u/work/new.txt", Target: "two" } },
])("the $name call whose args do not decode fails, so the hook can refuse it", ({ name, args }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(piCallOf({ id: "call_1", name, args }));

			expect(failure._tag).toBe("SchemaError");
		}),
	),
);
