import type { StreamOptions } from "@earendil-works/pi-ai";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";

import { ClaudeUsage, ClaudeUsageError } from "#src/client/providers/index.ts";

type Fetch = NonNullable<StreamOptions["fetch"]>;

export const fakeFetch = (reply: () => Response) => {
	const requests: Array<Parameters<Fetch>> = [];

	const fetch: Fetch = Object.assign(
		(...request: Parameters<Fetch>) => {
			requests.push(request);

			return Promise.resolve(reply());
		},
		{ preconnect: Function.constVoid },
	);

	return { fetch, requests };
};

export const weeklyLimitHit = () =>
	Response.json(
		{ type: "error", error: { type: "rate_limit_error", message: "limit" } },
		{
			status: 429,
			headers: {
				"anthropic-ratelimit-unified-status": "rejected",
				"anthropic-ratelimit-unified-7d-status": "rejected",
				"anthropic-ratelimit-unified-7d-reset": "1794438000",
			},
		},
	);

const unread = Effect.fail(ClaudeUsageError.make({ message: "this test reads no meters" }));

export const noMeters = Layer.mock(ClaudeUsage)({ plan: () => unread, probe: () => unread });
