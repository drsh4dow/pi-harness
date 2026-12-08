import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import { conversationOf, printReplyOf } from "./stream.ts";

const captured = (name: "ok" | "cont" | "tool-ran" | "wdeny" | "bad") =>
	Effect.promise(() => Bun.file(`${import.meta.dirname}/fixtures/${name}.jsonl`).text());

const conversation = "a8303fdc-556a-490f-8865-6f46887f0896";

const linesOf = (stream: string) => Str.split(Str.trim(stream), "\n");

const okEndingIn = (result: string) =>
	Effect.map(captured("ok"), (stream) => Arr.join([...Arr.take(linesOf(stream), 2), result], "\n"));

const firstLine = (why: string) => Str.split(why, "\n")[0] ?? "";

test.each([
	{ name: "a plain answer", stream: captured("ok"), reply: Result.succeed("ok\n") },
	{ name: "a resumed conversation's answer", stream: captured("cont"), reply: Result.succeed("ok\n") },
	{
		name: "an answer after a shell command",
		stream: captured("tool-ran"),
		reply: Result.succeed("Ran `echo hi` (exit code 0):\n\n```\nhi\n```\n"),
	},
	{
		name: "an answer that reports a write its deny rule refused",
		stream: captured("wdeny"),
		reply: Result.succeed(
			"I am blocked from creating `x.txt` using the `write_file` tool due to a permission check failure:\n\n`Permission denied for write_file(/tmp/agyprobe.rSQw/ws/x.txt). Matches user-configured deny rule.`\n",
		),
	},
	{
		name: "an unknown model's error",
		stream: captured("bad"),
		reply: Result.fail(
			`agy ended with status ERROR: invalid model selection (--model "no-such-model" --effort ""): model no-such-model is not recognized as a known model or custom model in settings`,
		),
	},
	{
		name: "a run whose tool calls agy denied, with an empty response and status SUCCESS",
		stream: okEndingIn(
			`{"event":"result","result":{"conversation_id":"${conversation}","status":"SUCCESS","response":"","denied_actions":[{"action":"command","display_name":"Bash"},{"action":"file","display_name":"Write"}]}}`,
		),
		reply: Result.fail("agy denied Bash, Write"),
	},
	{
		name: "a run that answered though agy denied one of its tool calls",
		stream: okEndingIn(
			`{"event":"result","result":{"conversation_id":"${conversation}","status":"SUCCESS","response":"done","denied_actions":[{"action":"command","display_name":"Bash"}]}}`,
		),
		reply: Result.fail("agy denied Bash"),
	},
	{
		name: "a blank response",
		stream: okEndingIn(
			`{"event":"result","result":{"conversation_id":"${conversation}","status":"SUCCESS","response":" \\n"}}`,
		),
		reply: Result.fail("agy ended with an empty response"),
	},
	{
		name: "an error with no error text",
		stream: okEndingIn(
			`{"event":"result","result":{"conversation_id":"${conversation}","status":"CANCELLED","response":""}}`,
		),
		reply: Result.fail("agy ended with status CANCELLED: no error given"),
	},
	{
		name: "a run cut off before its result event",
		stream: Effect.map(captured("ok"), (stream) => Arr.join(Arr.dropRight(linesOf(stream), 1), "\n")),
		reply: Result.fail("agy ended with no result event"),
	},
	{ name: "no output at all", stream: Effect.succeed(""), reply: Result.fail("agy ended with no result event") },
])("the reply of $name", ({ stream, reply }) =>
	Effect.runPromise(
		Effect.map(stream, (text) => {
			expect(Result.mapError(printReplyOf(text), firstLine)).toEqual(reply);
		}),
	),
);

test("an unknown model's error keeps agy's whole error text, with the models it knows", () =>
	Effect.runPromise(
		Effect.map(captured("bad"), (stream) => {
			const got = printReplyOf(stream);

			expect(Result.isFailure(got) && Str.includes("\n  Gemini 4 Neon (High)\n")(got.failure)).toBe(true);
		}),
	));

test.each([
	{ name: "a fresh run", file: "ok" as const, conversation: Option.some(conversation) },
	{ name: "a resumed run", file: "cont" as const, conversation: Option.some(conversation) },
	{
		name: "a run that ran a tool",
		file: "tool-ran" as const,
		conversation: Option.some("beb9ae0c-89eb-4450-b64f-7400ac619692"),
	},
	{ name: "a run that never started", file: "bad" as const, conversation: Option.none() },
])("the conversation of $name is its init event's, and none without one", ({ file, conversation: expected }) =>
	Effect.runPromise(
		Effect.map(captured(file), (stream) => {
			expect(conversationOf(stream)).toEqual(expected);
		}),
	),
);

test("lines that are not JSON or not an event agy's reply is read from are skipped", () =>
	Effect.runPromise(
		Effect.map(captured("tool-ran"), (captures) => {
			const stream = `warning: slow start\n${captures}\n{"event":"result"`;

			expect({ reply: printReplyOf(stream), conversation: conversationOf(stream) }).toEqual({
				reply: Result.succeed("Ran `echo hi` (exit code 0):\n\n```\nhi\n```\n"),
				conversation: Option.some("beb9ae0c-89eb-4450-b64f-7400ac619692"),
			});
		}),
	));
