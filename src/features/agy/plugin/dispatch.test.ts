import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { dispatch } from "./dispatch.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const broken = dispatch({
	SessionStart: () => Effect.die("no prompt"),
	PreToolUse: () => Effect.die("no guard"),
	PostToolUse: () => Effect.die("no label"),
});

const answerTo = (stdin: string) => broken({ stdin, env: {}, agentDir: "/pi/agent" });

test("a handler that dies denies the tool call with its defect, and adds nothing to the other events", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const answers = yield* Effect.forEach(
				[
					recordedPayloads.SessionStart,
					recordedPayloads.PreToolUse.run_command,
					recordedPayloads.PostToolUse.run_command,
				],
				(payload) => Effect.flatMap(encode(payload), answerTo),
			);

			expect(answers).toEqual([
				"{}",
				'{"decision":"deny","reason":"agy-hook: the PreToolUse handler failed: no guard"}',
				"{}",
			]);
		}),
	));

test.each([
	{ name: "is not JSON", stdin: "not json" },
	{ name: "names an event the plugin does not register", stdin: '{"hookEventName":"Stop"}' },
	{ name: "is a tool call without its tool", stdin: '{"hookEventName":"PreToolUse","conversationId":"c"}' },
])("stdin that $name is denied as a tool call", ({ stdin }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const answer = yield* answerTo(stdin);

			expect(answer).toStartWith('{"decision":"deny","reason":"agy-hook: ');
		}),
	),
);
