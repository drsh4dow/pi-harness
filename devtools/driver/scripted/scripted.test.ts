import { expect, test } from "bun:test";

import { type AssistantMessage, type Context, normalizeContext } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/compat";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import type * as Schema from "effect/Schema";

import { type Asked, Turn, scripted } from "./index.ts";

const claudeCode = { type: "text", text: "You are Claude Code, Anthropic's official CLI for Claude." };

const systemOf = (role: string) => [claudeCode, { type: "text", text: `<role>\n${role}\n</role>` }];

const leafRole = "You are a leaf. Your parent agent started you on one bounded task.";

const askedLikePi = (role: string): Schema.JsonObject => ({
	model: "claude-fable-5-2",
	max_tokens: 128_000,
	stream: true,
	system: systemOf(role),
	tools: [{ name: "Bash", description: "Execute a bash command", input_schema: { type: "object" } }],
	messages: [
		{ role: "user", content: [{ type: "text", text: "say hi" }] },
		{ role: "system", content: [], output_config: { effort: "high" } },
		{
			role: "assistant",
			content: [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "echo hi there" } }],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: "toolu_1",
					content: "hi there\n",
					is_error: false,
					cache_control: { type: "ephemeral" },
				},
			],
		},
		{ role: "system", content: [], output_config: { effort: "high" } },
	],
});

const post = (baseUrl: string, body: Schema.JsonObject) =>
	HttpClient.post(`${baseUrl}/v1/messages?beta=true`, { body: HttpBody.jsonUnsafe(body) });

test("a request built like pi's tells its agent, task, turn and newest user message", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const model = scripted({ reply: () => Turn.Text({ text: "ok" }) });

			yield* post(model.provider("ultra-b").baseUrl, askedLikePi(leafRole));
			yield* post(model.provider("ultra-a").baseUrl, askedLikePi("You own one slice of your parent agent's work."));
			yield* post(model.provider("ultra-a").baseUrl, askedLikePi("You work for the human at this terminal."));

			const leaf: Asked = {
				provider: "ultra-b",
				model: "claude-fable-5-2",
				agent: "leaf",
				task: "say hi",
				turn: 1,
				last: "hi there\n",
				system: `${claudeCode.text}\n<role>\n${leafRole}\n</role>`,
			};

			expect(model.asked()[0]).toEqual(leaf);
			expect(Arr.map(model.asked(), ({ provider, agent }) => `${provider} ${agent}`)).toEqual([
				"ultra-b leaf",
				"ultra-a owner",
				"ultra-a root",
			]);
		}).pipe(Effect.provide(FetchHttpClient.layer)),
	));

const fable = getBuiltinModel("anthropic", "claude-fable-5-2");

const streamed = (baseUrl: string, context: Context) =>
	Effect.promise(() =>
		anthropicMessagesApi()
			.stream({ ...fable, baseUrl }, normalizeContext(context), { apiKey: "sk-ant-oat-scripted", maxRetries: 0 })
			.result(),
	);

const tools = [
	{ name: "bash", description: "Run a command", parameters: { type: "object", properties: {} } },
	{ name: "read", description: "Read a file", parameters: { type: "object", properties: {} } },
];

const answered = (message: AssistantMessage) => ({
	content: message.content,
	stopReason: message.stopReason,
	usage: [message.usage.input, message.usage.output],
});

const resultOf = ([toolCallId, toolName, text]: readonly [string, string, string]) => ({
	role: "toolResult" as const,
	toolCallId,
	toolName,
	content: [{ type: "text" as const, text }],
	isError: false,
	timestamp: 0,
});

test("pi-ai's Anthropic client reads scripted tool calls, then sends their results back", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const model = scripted({
				reply: ({ turn, last }) =>
					turn === 0
						? Turn.Tools({
								calls: [
									{ name: "Bash", input: { command: "echo scripted-ok" } },
									{ name: "read", input: { path: "notes.md" } },
								],
							})
						: Turn.Text({ text: `done after ${last}` }),
				usage: { input: 120, output: 7 },
			});

			const { baseUrl } = model.provider("ultra-a");
			const prompt = { role: "user", content: "run it", timestamp: 0 } as const;
			const called = yield* streamed(baseUrl, { messages: [prompt], tools });

			expect(answered(called)).toEqual({
				content: [
					{ type: "toolCall", id: "toolu_1_0", name: "bash", arguments: { command: "echo scripted-ok" } },
					{ type: "toolCall", id: "toolu_1_1", name: "read", arguments: { path: "notes.md" } },
				],
				stopReason: "toolUse",
				usage: [120, 7],
			});

			const results = Arr.map(
				[
					["toolu_1_0", "bash", "scripted-ok\n"],
					["toolu_1_1", "read", "# Notes"],
				] as const,
				resultOf,
			);

			const replied = yield* streamed(baseUrl, { messages: [prompt, called, ...results], tools });

			expect(answered(replied)).toEqual({
				content: [{ type: "text", text: "done after scripted-ok\n\n# Notes" }],
				stopReason: "stop",
				usage: [120, 7],
			});

			expect(Arr.map(model.asked(), ({ turn, task, last }) => ({ turn, task, last }))).toEqual([
				{ turn: 0, task: "run it", last: "run it" },
				{ turn: 1, task: "run it", last: "scripted-ok\n\n# Notes" },
			]);
		}),
	));

test("a failure answers with its status, headers and JSON body", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const body = { type: "error", error: { type: "rate_limit_error", message: "limited" } };

			const model = scripted({
				reply: () =>
					Turn.Failure({ status: 429, body, headers: { "anthropic-ratelimit-unified-status": "rejected" } }),
			});

			const response = yield* post(model.provider("ultra-a").baseUrl, askedLikePi(leafRole));
			const json = yield* response.json;

			expect([response.status, response.headers["anthropic-ratelimit-unified-status"], json]).toEqual([
				429,
				"rejected",
				body,
			]);
		}).pipe(Effect.provide(FetchHttpClient.layer)),
	));

test("an unknown path is 404, and a reply that throws is a 500 naming the error", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const model = scripted({
				reply: () => {
					throw new Error("no turn for this request");
				},
			});

			const { baseUrl } = model.provider("ultra-a");
			const missing = yield* HttpClient.get(`${baseUrl}/v1/models`);
			const broken = yield* post(baseUrl, askedLikePi(leafRole));
			const json = yield* broken.json;

			expect([missing.status, broken.status, json]).toEqual([
				404,
				500,
				{ type: "error", error: { type: "api_error", message: "no turn for this request" } },
			]);
		}).pipe(Effect.provide(FetchHttpClient.layer)),
	));
