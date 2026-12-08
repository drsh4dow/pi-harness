import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { dispatch } from "./dispatch.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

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
				[
					recordedPayloads.SessionStart,
					recordedPayloads.PreToolUse.run_command,
					recordedPayloads.PostToolUse.run_command,
				],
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
