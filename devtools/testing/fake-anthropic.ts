import type { StreamOptions } from "@earendil-works/pi-ai";
import * as Function from "effect/Function";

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
