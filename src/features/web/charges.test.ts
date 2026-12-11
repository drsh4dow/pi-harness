import { expect, test } from "bun:test";

import type { UsageRecord } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";

import { ExaCharges } from "#src/client/web/index.ts";
import { chargesInSession } from "./charges.ts";

const exaUsage = (kind: string, model: string, total: number): UsageRecord => ({
	kind,
	provider: "exa",
	model,
	usage: {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total, totalFromProvider: true },
	},
});

test("each Exa charge goes to the session as one usage entry priced at what Exa billed", () => {
	const appended: Array<UsageRecord> = [];

	const charges = chargesInSession({
		appendUsage: (record) => {
			appended.push(record);
		},
	});

	return Effect.gen(function* () {
		const { record } = yield* ExaCharges;

		yield* record({ endpoint: "search", usd: 0.005 });
		yield* record({ endpoint: "contents", usd: 0.001 });

		expect(appended).toEqual([exaUsage("web_search", "search", 0.005), exaUsage("web_fetch", "contents", 0.001)]);
	}).pipe(Effect.provide(charges), Effect.runPromise);
});

test("a charge whose session pi has replaced is dropped, and the tool call goes on", () => {
	const charges = chargesInSession({
		appendUsage: () => {
			throw new Error("This extension ctx is stale after session replacement or reload.");
		},
	});

	return Effect.gen(function* () {
		const { record } = yield* ExaCharges;
		const recorded = yield* Effect.exit(record({ endpoint: "search", usd: 0.005 }));

		expect(recorded._tag).toBe("Success");
	}).pipe(Effect.provide(charges), Effect.runPromise);
});
