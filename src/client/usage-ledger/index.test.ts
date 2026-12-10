import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { scratchFolder } from "#devtools/testing/index.ts";
import { recordReply } from "./index.ts";

const scratch = scratchFolder("usage-ledger-client");

const now = DateTime.makeUnsafe("2026-11-10T12:00:00Z");

const nowMs = DateTime.toEpochMillis(now);

interface Reply {
	readonly timestamp: number;
	readonly provider: string;
	readonly usd: number;
}

const world = (name: string) => ({
	dir: `${scratch}/${name}/usage-ledger`,
	sessionsDir: `${scratch}/${name}/sessions`,
});

const inWorld = <Value, Failure>(run: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	run.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

const unwritable: ReadonlyArray<Reply & { readonly name: string }> = [
	{ name: "a provider holding a tab", timestamp: nowMs, provider: "open\tai", usd: 1 },
	{ name: "a provider holding a line break", timestamp: nowMs, provider: "open\nai", usd: 1 },
	{ name: "a provider holding a carriage return", timestamp: nowMs, provider: "openai\r", usd: 1 },
	{ name: "an empty provider", timestamp: nowMs, provider: "", usd: 1 },
	{ name: "a cost that is not a number", timestamp: nowMs, provider: "openai", usd: Number.NaN },
	{ name: "a cost past any number", timestamp: nowMs, provider: "openai", usd: Number.POSITIVE_INFINITY },
	{ name: "a timestamp that is no time", timestamp: Number.POSITIVE_INFINITY, provider: "openai", usd: 1 },
	{ name: "a fractional timestamp", timestamp: nowMs + 0.5, provider: "openai", usd: 1 },
	{ name: "a negative timestamp", timestamp: -1, provider: "openai", usd: 1 },
	{ name: "a timestamp past the last day a date holds", timestamp: 1e16, provider: "openai", usd: 1 },
];

test.each(unwritable)("a reply with $name is refused, and nothing is written", ({ name, ...entry }) =>
	inWorld(
		Effect.gen(function* () {
			const at = world(name);
			const fs = yield* FileSystem.FileSystem;
			const refused = yield* Effect.flip(recordReply({ dir: at.dir, entry }));
			const made = yield* fs.exists(at.dir);

			expect(refused._tag).toBe("UsageLedgerError");
			expect(made).toBe(false);
		}),
	),
);
