import { expect, test } from "bun:test";

import type { AssistantMessage, UserMessage } from "@earendil-works/pi-ai";
import * as Str from "effect/String";
import { API, PROVIDER } from "pi-antigravity-acp/src/catalog.ts";
import { noUsage } from "pi-antigravity-acp/src/draft.ts";
import { planTurn, renderHistory } from "pi-antigravity-acp/src/stream.ts";

const header = "Conversation so far, supplied by the client as context:\n\n";

const user = (content: string): UserMessage => ({ role: "user", content, timestamp: 0 });

const reply = (text: string): AssistantMessage => ({
	role: "assistant",
	api: API,
	provider: PROVIDER,
	model: "gemini-4-neon",
	content: [{ type: "text", text }],
	usage: noUsage(),
	stopReason: "stop",
	timestamp: 0,
	responseId: "session/1.1",
});

const assignment = user("Set the alert colour.");
const answer = user("Use cobalt blue.");
const question = reply("Which colour?");

test("a resumed conversation sends only the new message", () => {
	const plan = planTurn([assignment, question, answer], question.responseId);

	expect({ missed: plan.missed, prompt: plan.prompt }).toEqual({ missed: [], prompt: [answer] });
});

test("a lost conversation replays a short exchange whole", () => {
	const plan = planTurn([assignment, question, answer], "new-session/1.1");

	expect(renderHistory(plan.missed)).toBe(`${header}User: Set the alert colour.\n\nAssistant: Which colour?`);
	expect(plan.prompt).toEqual([answer]);
});

test("long replies give way to earlier inputs and the latest output", () => {
	const filler = Str.repeat(30_000)("a");
	const history = renderHistory([assignment, reply(filler), answer, reply(`${filler}done`)]);

	expect(history).toStartWith(header);
	expect(history.length - header.length).toBeLessThanOrEqual(24_000);
	expect(history).toContain("User: Set the alert colour.\n\nUser: Use cobalt blue.\n\nAssistant: ");
	expect(history).toEndWith("done");
});

test("a replay cannot silently truncate the assignment", () => {
	expect(() => renderHistory([user(Str.repeat(24_001)("a")), question])).toThrow("Nothing was sent");
});
