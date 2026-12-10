import type { MessageEndEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { piHost } from "#src/client/pi/index.ts";
import { recordReply } from "#src/client/usage-ledger/index.ts";

const PricedReply = Schema.Struct({
	role: Schema.Literal("assistant"),
	provider: Schema.String,
	timestamp: Schema.Finite,
	stopReason: Schema.optionalKey(Schema.String),
	usage: Schema.Struct({
		totalTokens: Schema.optionalKey(Schema.Finite),
		cost: Schema.Struct({ total: Schema.Finite }),
	}),
});

const decodeReply = Schema.decodeUnknownOption(PricedReply);

const billed = ({ stopReason, usage }: typeof PricedReply.Type) =>
	stopReason !== "aborted" || (usage.totalTokens ?? 0) !== 0 || usage.cost.total !== 0;

export const usageLedger =
	(dir: string) =>
	(pi: {
		readonly on: {
			(event: "message_end", handler: (event: Pick<MessageEndEvent, "message">) => Promise<void> | undefined): void;
			(event: "session_shutdown", handler: () => Promise<void>): void;
		};
	}) => {
		const host = piHost(NodeServices.layer);

		pi.on("message_end", ({ message }) =>
			decodeReply(message).pipe(
				Option.filter(billed),
				Option.map(({ provider, timestamp, usage }) =>
					host.run(
						recordReply({ dir, entry: { timestamp, provider, usd: usage.cost.total } }).pipe(
							Effect.ignore({ log: "Warn" }),
						),
					),
				),
				Option.getOrUndefined,
			),
		);

		pi.on("session_shutdown", () => host.dispose());
	};
