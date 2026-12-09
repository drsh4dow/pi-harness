import { afterEach, expect, mock, spyOn, test } from "bun:test";

import { type StreamOptions, normalizeContext } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { fakeFetch, weeklyLimitHit } from "#devtools/testing/index.ts";
import { anthropicLimitWatchedApi } from "./index.ts";

afterEach(() => {
	mock.restore();
});

const globalAnswering = (reply: Response) => spyOn(globalThis, "fetch").mockResolvedValue(reply);

const streamed = Effect.fn("streamed")(function* (options: StreamOptions) {
	const backs: Array<DateTime.Utc> = [];

	const api = anthropicLimitWatchedApi((back) => {
		backs.push(back);
	});

	const model = getBuiltinModel("anthropic", "claude-opus-5-5");
	const context = normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 0 }] });

	yield* Effect.promise(() => api.streamSimple(model, context, { apiKey: "sk-ant-api03-test", ...options }).result());

	return backs;
});

const stopHere = () => Response.json({ error: { message: "stop here" } }, { status: 400 });

test("with no fetch in the options, a request goes through globalThis.fetch and its 429 tells when the limit lifts", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const globalFetch = globalAnswering(weeklyLimitHit());

			const backs = yield* streamed({});

			expect(globalFetch).toHaveBeenCalledTimes(1);
			expect(backs).toEqual([DateTime.makeUnsafe(1_794_438_000_000)]);
		}),
	));

test("a fetch in the options carries the request instead of globalThis.fetch, and a reply other than 429 tells nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const globalFetch = globalAnswering(stopHere());
			const { fetch, requests } = fakeFetch(stopHere);

			const backs = yield* streamed({ fetch });

			expect(requests).toHaveLength(1);
			expect(globalFetch).not.toHaveBeenCalled();
			expect(backs).toEqual([]);
		}),
	));
