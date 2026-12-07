import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { dispatch } from "./dispatch.ts";

const session = {
	conversationId: "7d1f6c1e-0b1f-4f0a-9a43-2f3c5a1d9e10",
	cwd: "/home/u/repo",
	transcriptPath: "/home/u/.gemini/antigravity-cli/brain/7d1f6c1e/.system_generated/logs/transcript_full.jsonl",
	workspacePaths: ["/home/u/repo"],
};

const toolCall = { id: "toolu_01", name: "run_command", args: { CommandLine: "bun test" } };

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const payloads = {
	SessionStart: { ...session, hookEventName: "SessionStart" },
	PreToolUse: { ...session, hookEventName: "PreToolUse", toolCall },
	PostToolUse: { ...session, hookEventName: "PostToolUse", toolCall, error: "" },
};

const harness = { PI_HARNESS_AGY: "1", PI_OWNED_WORK_ROLE: "root" };

const broken = dispatch({
	SessionStart: () => Effect.die("no prompt"),
	PreToolUse: () => Effect.die("no guard"),
	PostToolUse: () => Effect.die("no label"),
});

const answerTo = (stdin: string, env: Readonly<Record<string, string>>) =>
	broken({ stdin, env, agentDir: "/pi/agent" });

test("in a harness session a handler that dies denies the tool call with its defect, and adds nothing to the other events", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const answers = yield* Effect.forEach(
				[payloads.SessionStart, payloads.PreToolUse, payloads.PostToolUse],
				(payload) => Effect.flatMap(encode(payload), (stdin) => answerTo(stdin, harness)),
			);

			expect(answers).toEqual([
				"{}",
				'{"decision":"deny","reason":"agy-hook: the PreToolUse handler failed: no guard"}',
				"{}",
			]);
		}),
	));

test("in a harness session stdin that does not decode is denied, while a plain session fails with the schema error", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const inHarness = yield* answerTo("not json", harness);
			const plain = yield* Effect.flip(answerTo("not json", {}));

			expect({ inHarness, plain: plain._tag }).toEqual({
				inHarness: '{"decision":"deny","reason":"agy-hook: Expected a valid JSON string"}',
				plain: "SchemaError",
			});
		}),
	));
