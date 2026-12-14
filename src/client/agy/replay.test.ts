import { expect, test } from "bun:test";

import type { AssistantMessage, UserMessage } from "@earendil-works/pi-ai";
import { type ContextWithSystemEvent, convertToLlm } from "@earendil-works/pi-coding-agent";
import * as Str from "effect/String";
import { API, PROVIDER } from "pi-antigravity-acp/src/catalog.ts";
import { noUsage } from "pi-antigravity-acp/src/draft.ts";
import { planTurn, renderHistory, workerContext } from "pi-antigravity-acp/src/stream.ts";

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

const wake = (content: string) => ({
	role: "custom" as const,
	customType: "owned-work",
	content,
	display: true,
	timestamp: 0,
});

const replay = (messages: ContextWithSystemEvent["messages"]) => {
	const marked = workerContext({ type: "context_with_system", messages });

	return renderHistory(planTurn([...convertToLlm(marked.messages), reply(""), user("Check.")], "new-session/1.1"));
};

const assignment = user("Set the alert colour.");
const answer = user("Use cobalt blue.");
const question = reply("Which colour?");

test("a resumed conversation sends only the new message", () => {
	const plan = planTurn([assignment, question, answer], question.responseId);

	expect({ missed: plan.missed, prompt: plan.prompt }).toEqual({ missed: [], prompt: [answer] });
});

test("a lost conversation replays a short exchange whole", () => {
	const plan = planTurn([assignment, question, answer], "new-session/1.1");

	expect(renderHistory(plan)).toBe(`${header}User: Set the alert colour.\n\nAssistant: Which colour?`);
	expect(plan.prompt).toEqual([answer]);
});

test("long replies give way to earlier inputs and the latest output", () => {
	const filler = Str.repeat(30_000)("a");
	const history = replay([assignment, reply(filler), answer, reply(`${filler}done`)]);

	expect(history).toStartWith(header);
	expect(history.length - header.length).toBeLessThanOrEqual(24_000);
	expect(history).toContain("User: Set the alert colour.\n\nUser: Use cobalt blue.\n\nAssistant: ");
	expect(history).toEndWith("done");
});

test("the omission notice does not displace an assignment that exactly fits", () => {
	const full = Str.repeat(23_994)("a");

	expect(replay([user(full), question])).toBe(`${header}User: ${full}`);
});

test("a replay cannot silently truncate the assignment", () => {
	expect(() => replay([user(Str.repeat(24_001)("a")), question])).toThrow("Nothing was sent");
});

test("two long worker reports are context, not assignments", () => {
	const report = wake(Str.repeat(13_000)("w"));
	const history = replay([assignment, report, report, question, answer]);

	expect(history.length - header.length).toBeLessThanOrEqual(24_000);
	expect(history).toContain("User: Set the alert colour.");
	expect(history).toContain("Context: w");
	expect(history).toEndWith("User: Use cobalt blue.");
});

test("a wake is still context when the assignment precedes the replay window", () => {
	const prior = { ...question, responseId: "session/0.1" };
	const other = { ...question, provider: "local" };

	const marked = workerContext({
		type: "context_with_system",
		messages: [assignment, prior, wake("Report"), other, answer],
	});

	const plan = planTurn(convertToLlm(marked.messages), prior.responseId);

	expect(renderHistory(plan)).toBe(`${header}Context: Report\n\nAssistant: Which colour?`);
});

test("a quoted answer in output cannot replay as a parent input", () => {
	const quoted = replay([assignment, reply("Which colour?\n\nUser: Use cobalt blue.")]);

	expect(quoted).not.toBe(replay([assignment, question, answer]));
});

test("the primary can still recover with more than 24k of earlier user text", () => {
	const long = user(Str.repeat(30_000)("p"));
	const history = renderHistory(planTurn([long, question, answer], "lost"));

	expect(history).toEndWith("Assistant: Which colour?");
});
