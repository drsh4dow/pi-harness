import type { ProviderStreams, StreamOptions } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/compat";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { piHost } from "#src/client/pi/index.ts";
import { backAt } from "#src/client/providers/claude-usage/index.ts";

const host = piHost(Layer.empty);

const tooManyRequests = 429;

export const anthropicLimitWatchedApi = (limited: (back: DateTime.Utc) => void): ProviderStreams => {
	const api = anthropicMessagesApi();

	const watching =
		(fetch: typeof globalThis.fetch) =>
		(...request: Parameters<typeof fetch>) =>
			host.run(
				Effect.gen(function* () {
					const response = yield* Effect.promise(() => fetch(...request));
					const now = yield* DateTime.now;

					if (response.status === tooManyRequests) {
						limited(backAt({ headers: response.headers, now }));
					}

					return response;
				}),
			);

	const watched = (options?: StreamOptions) => {
		const fetch = options?.fetch ?? globalThis.fetch;

		return { ...options, fetch: Object.assign(watching(fetch), { preconnect: fetch.preconnect }) };
	};

	return {
		...api,
		stream: (model, context, options) => api.stream(model, context, watched(options)),
		streamSimple: (model, context, options) => api.streamSimple(model, context, watched(options)),
	};
};
