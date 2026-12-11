import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { SystemPromptPayload, render, systemBlocks } from "./render.ts";

const reportOf = (payload: SystemPromptPayload) => ({
	piVersion: "1.0.0",
	project: "/p",
	captures: [{ title: "Root agent", whichPi: "The pi you start.", blocks: systemBlocks(payload) }],
});

const fenced = "````text\nYou are pi.\n\nFollow the rules.\n````";

const payloadRows = [
	{
		name: "an Anthropic request shows its system blocks",
		payload: {
			model: "claude-opus-5-5",
			system: [
				{ type: "text", text: "You are pi." },
				{ type: "text", text: "Follow the rules." },
			],
			messages: [{ role: "user", content: "ok" }],
		},
	},
	{
		name: "an OpenAI Responses request shows its developer and system messages, and not its tool list",
		payload: {
			model: "gpt-6.2-sol",
			input: [
				{ type: "additional_tools", role: "developer", tools: [{ type: "function", name: "read" }] },
				{ role: "developer", content: "You are pi." },
				{ role: "system", content: "Follow the rules." },
				{ role: "user", content: [{ type: "input_text", text: "ok" }] },
				{ type: "configuration_update", reasoning: { effort: "high" } },
			],
		},
	},
	{
		name: "a Gemini request shows its system instruction",
		payload: {
			model: "gemini-4-neon",
			contents: [{ role: "user", parts: [{ text: "ok" }] }],
			config: { systemInstruction: "You are pi.\n\nFollow the rules.", maxOutputTokens: 1 },
		},
	},
];

test.each(payloadRows)("$name", (row) =>
	Effect.gen(function* () {
		const payload = yield* Schema.decodeEffect(SystemPromptPayload)(row.payload);

		expect(render(reportOf(payload))).toContain(`## Root agent\n\nThe pi you start.\n\n${fenced}`);
	}).pipe(Effect.runPromise),
);
