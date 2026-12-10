import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type { PreToolUseInput } from "./hook.ts";
import { type PiCall, piCallOf } from "./translate.ts";

const recorded: ReadonlyArray<{
	readonly name: string;
	readonly toolCall: PreToolUseInput["toolCall"];
	readonly call: PiCall;
}> = [
	{
		name: "write_file",
		toolCall: {
			args: { Content: "one two three", Overwrite: true, Path: "/home/u/work/new.txt" },
			id: "call_11637902118949562670",
			name: "write_file",
		},
		call: { toolName: "write", input: { path: "/home/u/work/new.txt", content: "one two three" } },
	},
	{
		name: "a single-edit edit_file",
		toolCall: {
			args: { Path: "/home/u/work/new.txt", Replacement: "TWO", Target: "two" },
			id: "call_9199361002730182149",
			name: "edit_file",
		},
		call: { toolName: "edit", input: { path: "/home/u/work/new.txt", edits: [{ oldText: "two", newText: "TWO" }] } },
	},
	{
		name: "a multi-edit edit_file",
		toolCall: {
			args: {
				Path: "/home/u/work/new.txt",
				Edits: [
					{ Target: "one", Replacement: "ONE" },
					{ Target: "three", Replacement: "THREE" },
				],
			},
			id: "call_2",
			name: "edit_file",
		},
		call: {
			toolName: "edit",
			input: {
				path: "/home/u/work/new.txt",
				edits: [
					{ oldText: "one", newText: "ONE" },
					{ oldText: "three", newText: "THREE" },
				],
			},
		},
	},
	{
		name: "run_command",
		toolCall: { args: { CommandLine: "echo hello", Cwd: "/home/u/work" }, id: "call_3", name: "run_command" },
		call: { toolName: "bash", input: { command: "echo hello" } },
	},
];

test.each(recorded)("$name becomes pi's $call.toolName call", ({ toolCall, call }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const translated = yield* piCallOf(toolCall);

			expect(translated).toEqual(Option.some(call));
		}),
	),
);

test.each([
	{ name: "search_web", args: { query: "effect schema" } },
	{ name: "read_file", args: { Path: "/home/u/work/notes.md" } },
])("$name, a tool no pi policy gates, translates to nothing", ({ name, args }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const translated = yield* piCallOf({ id: "call_1", name, args });

			expect(translated).toEqual(Option.none());
		}),
	),
);

test.each([
	{ name: "write_file", args: { Content: "no path" } },
	{ name: "run_command", args: { CommandLine: 42 } },
	{ name: "edit_file", args: { Path: "/home/u/work/new.txt", Target: "two" } },
	{ name: "edit_file", args: { Path: "/home/u/work/new.txt", Edits: [{ Target: "two" }] } },
])("the $name call whose args $args do not decode fails, so the hook can refuse it", ({ name, args }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(piCallOf({ id: "call_1", name, args }));

			expect(failure._tag).toBe("SchemaError");
		}),
	),
);
