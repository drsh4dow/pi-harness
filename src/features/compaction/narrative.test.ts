import { expect, test } from "bun:test";

import type { SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import {
	type Ctx,
	answering,
	compact,
	delegateEnv,
	eventFor,
	modelWith,
	ops,
	readA,
	reply,
	sessionWithPrior,
	sessionWithTask,
	task,
} from "./session.fixture.ts";
import { carriedNote, narrativeCap } from "./summary.ts";

const carriedTail = `\nPrior narrative.\n\n<task>\n${task}\n\nGo on.\n</task>\n\n<read-files>\nsrc/a.ts\nsrc/new.ts\n</read-files>\n\n<modified-files>\nsrc/b.ts\n</modified-files>`;

const failedRows: ReadonlyArray<{
	readonly name: string;
	readonly ctx: () => Ctx;
	readonly event?: (event: SessionBeforeCompactEvent) => SessionBeforeCompactEvent;
}> = [
	{
		name: "a narrative call that throws",
		ctx: () => modelWith([() => Promise.reject(new Error("socket closed"))]).ctx,
	},
	{
		name: "a narrative call that stops with an error",
		ctx: () => answering(reply({ text: "Half a narrative.", stopReason: "error" })).ctx,
	},
	{
		name: "a narrative call that answers with a tool call",
		ctx: () =>
			answering({
				...reply({ text: "Reading first." }),
				content: [
					{ type: "text", text: "Reading first." },
					{ type: "toolCall", id: "call-1", name: "read", arguments: { path: "src/a.ts" } },
				],
				stopReason: "toolUse",
			}).ctx,
	},
	{ name: "a session with no model", ctx: () => ({ ...answering().ctx, model: undefined }) },
	{
		name: "a narrative step that throws outside the model call",
		ctx: () => answering().ctx,
		event: (event) => ({
			...event,
			get customInstructions(): string {
				throw new Error("the instructions are gone");
			},
		}),
	},
];

test.each(failedRows)("$name carries the prior narrative, the anchor and the file lists", (row) =>
	run(
		Effect.gen(function* () {
			const made = eventFor({ session: sessionWithPrior(), fileOps: ops({ read: ["src/new.ts"] }) });
			const event = row.event?.(made) ?? made;
			const { summary, details } = yield* compact({ env: delegateEnv, event, ctx: row.ctx() });

			expect({
				opensWithNote: Str.startsWith(carriedNote)(summary),
				endsWithPriorAnchorAndFiles: Str.endsWith(carriedTail)(summary),
				narrative: details.narrative,
			}).toEqual({ opensWithNote: true, endsWithPriorAnchorAndFiles: true, narrative: "Prior narrative." });
		}),
	),
);

test("without a narrative of ours, the summary pi wrote is the prior narrative, cut to the cap", () =>
	run(
		Effect.gen(function* () {
			const session = sessionWithTask();
			const kept = session.appendMessage({ role: "user", content: "Go on.", timestamp: 0 });

			session.appendCompaction(Str.repeat(13_000)("p"), kept, 90_000, { readFiles: [], modifiedFiles: [] });

			const { details } = yield* compact({
				env: delegateEnv,
				event: eventFor({ session, fileOps: readA }),
				ctx: answering(reply({ text: "", stopReason: "error" })).ctx,
			});

			expect(details.narrative).toBe(Str.repeat(narrativeCap)("p"));
		}),
	));

const over = Str.repeat(13_000)("x");

test("a reply over the cap gets one retry, and the entry counts the usage of both", () =>
	run(
		Effect.gen(function* () {
			const short = Str.repeat(2000)("y");

			const { prompts, ctx } = answering(
				reply({ text: over, stopReason: "stop", cost: 0.25 }),
				reply({ text: short, stopReason: "stop", cost: 0.5 }),
			);

			const entry = yield* compact({
				env: delegateEnv,
				event: eventFor({ session: sessionWithTask(), fileOps: readA }),
				ctx,
			});

			expect({
				narrative: entry.details.narrative,
				usage: entry.usage,
			}).toEqual({
				narrative: short,
				usage: {
					input: 2000,
					output: 200,
					cacheRead: 20,
					cacheWrite: 2,
					totalTokens: 2222,
					cost: { input: 0.375, output: 0.375, cacheRead: 0, cacheWrite: 0, total: 0.75 },
				},
			});
			expect(prompts[1]).toContain("13000");
		}),
	));

test("after a length stop, the retry keeps only the text blocks in order", () =>
	run(
		Effect.gen(function* () {
			const { ctx } = answering(reply({ text: "Half a narr", stopReason: "length" }), {
				...reply({ text: "" }),
				content: [
					{ type: "text", text: "  Goal." },
					{ type: "thinking", thinking: "Not part of the narrative." },
					{ type: "text", text: "Next step.  " },
				],
			});

			const { details } = yield* compact({
				env: delegateEnv,
				event: eventFor({ session: sessionWithTask(), fileOps: readA }),
				ctx,
			});

			expect(details.narrative).toBe("Goal.\nNext step.");
		}),
	));

test("two replies over the cap carry the prior narrative, after exactly one retry", () =>
	run(
		Effect.gen(function* () {
			const { prompts, ctx } = answering(
				reply({ text: over }),
				reply({ text: over }),
				reply({ text: "Never asked." }),
			);

			const entry = yield* compact({
				env: delegateEnv,
				event: eventFor({ session: sessionWithPrior(), fileOps: readA }),
				ctx,
			});

			expect({
				calls: prompts.length,
				opensWithNote: Str.startsWith(carriedNote)(entry.summary),
				narrative: entry.details.narrative,
				cost: entry.usage?.cost.total,
			}).toEqual({ calls: 2, opensWithNote: true, narrative: "Prior narrative.", cost: 0.5 });
		}),
	));

test("a split turn's prefix reaches the narrative call after the messages to summarize", () =>
	run(
		Effect.gen(function* () {
			const { prompts, ctx } = answering(reply({ text: "Narrative." }));
			const event = eventFor({ session: sessionWithTask(), fileOps: readA });
			const prefix = { role: "user" as const, content: "Then split the lexer.", timestamp: 0 };

			yield* compact({
				env: delegateEnv,
				event: { ...event, preparation: { ...event.preparation, isSplitTurn: true, turnPrefixMessages: [prefix] } },
				ctx,
			});

			expect(prompts[0]).toContain("[User]: Read src/a.ts and edit it.\n\n[User]: Then split the lexer.");
		}),
	));
