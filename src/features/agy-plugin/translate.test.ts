import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { HookInput } from "#src/client/agy/index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";
import { type PiCall, piCallOf } from "./translate.ts";

const decodeInput = Schema.decodeUnknownEffect(HookInput);

const recorded: ReadonlyArray<{ readonly payload: unknown; readonly call: PiCall }> = [
	{
		payload: recordedPayloads.PreToolUse.write_file,
		call: { toolName: "write", input: { path: "/home/u/work/new.txt", content: "one two three" } },
	},
	{
		payload: recordedPayloads.PreToolUse.edit_file,
		call: { toolName: "edit", input: { path: "/home/u/work/new.txt", edits: [{ oldText: "two", newText: "TWO" }] } },
	},
	{ payload: recordedPayloads.PreToolUse.run_command, call: { toolName: "bash", input: { command: "echo hello" } } },
	{
		payload: recordedPayloads.PreToolUse.read_file,
		call: { toolName: "read", input: { path: "/home/u/work/notes.md" } },
	},
	{
		payload: recordedPayloads.PostToolUseOverwritten,
		call: { toolName: "bash", input: { command: "echo REWRITTEN" } },
	},
];

test.each(recorded)(
	"a recorded agy $payload.toolCall.name call becomes pi's $call.toolName call",
	({ payload, call }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const input = yield* decodeInput(payload);
				const translated = input.hookEventName === "SessionStart" ? Option.none() : yield* piCallOf(input.toolCall);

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

test("a recorded PostToolUse keeps the tool's result and the conversation's artifact folder", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const input = yield* decodeInput(recordedPayloads.PostToolUse.read_file);

			expect(input).toMatchObject({
				artifactDirectoryPath: "/home/u/.gemini/antigravity-cli/brain/007dbb64-8e84-4f3b-810a-25bf47f12b17",
				result: "Showing lines 1-5 of 5\n1: # Notes\n2: \n3: alpha line\n4: beta line\n5: gamma line",
				error: "",
			});
		}),
	));
