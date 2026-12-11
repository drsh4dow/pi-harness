import type { ExtensionAPI, UsageRecord } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { type Charge, ExaCharges } from "#src/client/web/index.ts";

const kinds = { search: "web_search", contents: "web_fetch" } as const satisfies Record<Charge["endpoint"], string>;

const usageOf = ({ endpoint, usd }: Charge): UsageRecord => ({
	kind: kinds[endpoint],
	provider: "exa",
	model: endpoint,
	usage: {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: usd, totalFromProvider: true },
	},
});

class StaleSession extends Schema.TaggedError<StaleSession, { readonly brand: unique symbol }>()("StaleSession", {
	message: Schema.String,
}) {}

export const chargesInSession = (pi: Pick<ExtensionAPI, "appendUsage">): Layer.Layer<ExaCharges> =>
	Layer.succeed(ExaCharges, {
		record: (charge) =>
			Effect.ignore(
				Effect.try({
					try: () => {
						pi.appendUsage(usageOf(charge));
					},
					catch: (cause) => StaleSession.make({ message: String(cause) }),
				}),
			),
	});
