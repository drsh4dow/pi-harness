import { expect, test } from "bun:test";

import * as Arr from "effect/Array";

import { googleAiUltraPricedModels } from "./index.ts";

test("google-ai-ultra's models carry google's list prices, and leave the api, endpoint and provider to pi", () => {
	const models = googleAiUltraPricedModels();

	expect(Arr.map(models, ({ id, cost }) => ({ id, cost }))).toEqual([
		{ id: "gemini-3.5-flash-lite", cost: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite: 0 } },
		{ id: "gemini-4-carbon", cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 0 } },
		{ id: "gemini-4-hydrogen", cost: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0 } },
		{ id: "gemini-4-neon", cost: { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 } },
	]);
	expect(Arr.filter(models, (model) => "api" in model || "baseUrl" in model || "provider" in model)).toEqual([]);
});
