import { expect, test } from "bun:test";

import * as Arr from "effect/Array";

import { googleAiUltraPricedModels, replyListCost } from "./index.ts";

test("google-ai-ultra's models carry google's list prices, and leave the api, endpoint and provider to pi", () => {
	const models = googleAiUltraPricedModels();

	expect(Arr.map(models, ({ id, cost }) => ({ id, cost }))).toEqual([
		{ id: "gemini-3.5-flash-lite", cost: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite: 0 } },
		{ id: "gemini-4-carbon", cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 } },
		{ id: "gemini-4-hydrogen", cost: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0 } },
		{ id: "gemini-4-neon", cost: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 } },
		{ id: "gemini-helium", cost: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0 } },
	]);
	expect(Arr.filter(models, (model) => "api" in model || "baseUrl" in model || "provider" in model)).toEqual([]);
});

const tokens = { input: 1_000_000, output: 100_000, cacheRead: 2_000_000, cacheWrite: 0 };

const noTokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const neon = { provider: "google-ai-ultra", model: "gemini-4-neon" };

const rows = [
	{
		name: "a google-ai-ultra reply stored at no cost is priced from its tokens",
		reply: { ...neon, usage: { ...tokens, cost: { total: 0 } } },
		usd: 4.8,
	},
	{
		name: "a google-ai-ultra reply that has a cost keeps it",
		reply: { ...neon, usage: { ...tokens, cost: { total: 0.5 } } },
		usd: 0.5,
	},
	{
		name: "a google-ai-ultra reply that used no token costs nothing",
		reply: { ...neon, usage: { ...noTokens, cost: { total: 0 } } },
		usd: 0,
	},
	{
		name: "a google-ai-ultra reply from a model google does not list costs nothing",
		reply: { provider: "google-ai-ultra", model: "gemini-unlisted", usage: { ...tokens, cost: { total: 0 } } },
		usd: 0,
	},
	{
		name: "a google-ai-ultra reply that names no model costs nothing",
		reply: { provider: "google-ai-ultra", usage: { ...tokens, cost: { total: 0 } } },
		usd: 0,
	},
	{
		name: "another provider's reply stored at no cost stays free",
		reply: { provider: "openai", model: "gemini-4-neon", usage: { ...tokens, cost: { total: 0 } } },
		usd: 0,
	},
];

test.each(rows)("$name", ({ reply, usd }) => {
	const before = structuredClone(reply);

	expect(replyListCost(reply)).toBeCloseTo(usd, 10);
	expect(reply).toEqual(before);
});
