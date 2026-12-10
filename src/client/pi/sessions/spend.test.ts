import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";

import { scratchFolder } from "#devtools/testing/index.ts";
import { repliesBetween } from "./index.ts";

const scratch = scratchFolder("pi-sessions-spend");

const since = DateTime.makeUnsafe("2026-10-11T12:00:00Z");

const until = DateTime.makeUnsafe("2026-11-09T00:00:00Z");

const at = (iso: string) => DateTime.toEpochMillis(DateTime.makeUnsafe(iso));

interface Reply {
	readonly provider: string;
	readonly timestamp: number;
	readonly cost: number;
}

const replyLine = ({ provider, timestamp, cost }: Reply) =>
	`{"type":"message","id":"a1","message":{"role":"assistant","provider":"${provider}","model":"m","timestamp":${timestamp},"usage":{"cost":{"total":${cost}}}}}`;

const sessionsWith = (name: string, files: Readonly<Record<string, ReadonlyArray<string>>>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const root = `${scratch}/${name}`;

		yield* Effect.forEach(Rec.toEntries(files), ([file, lines]) =>
			Effect.andThen(
				fs.makeDirectory(path.dirname(`${root}/${file}`), { recursive: true }),
				fs.writeFileString(`${root}/${file}`, Arr.join(lines, "\n")),
			),
		);

		return root;
	});

const byCost = Order.mapInput(Order.Number, ({ cost }: Reply) => cost);

const mixed = {
	"--home--/one.jsonl": [
		`{"type":"model_change","provider":"openai"}`,
		replyLine({ provider: "openai", timestamp: at("2026-11-01T00:00:00Z"), cost: 1.25 }),
		replyLine({ provider: "openai", timestamp: at("2026-09-01T00:00:00Z"), cost: 100 }),
		replyLine({ provider: "openai", timestamp: DateTime.toEpochMillis(since), cost: 2 }),
		replyLine({ provider: "openai", timestamp: DateTime.toEpochMillis(until) - 1, cost: 3 }),
		replyLine({ provider: "openai", timestamp: DateTime.toEpochMillis(until), cost: 200 }),
		replyLine({ provider: "ultra-a", timestamp: at("2026-11-01T00:00:00Z"), cost: 7 }),
		replyLine({ provider: "google", timestamp: at("2026-11-02T00:00:00Z"), cost: 0.25 }),
		replyLine({ provider: "google", timestamp: at("2026-09-02T00:00:00Z"), cost: 50 }),
		`{"type":"message","message":{"role":"assistant","content":[{"type":"toolCall","arguments":{"provider":"openai"}}],"provider":"ultra-a","timestamp":${at("2026-11-01T00:00:00Z")},"usage":{"cost":{"total":11}}}}`,
		"not json",
	],
	"--home--/delegates/child.jsonl": [
		replyLine({ provider: "openai", timestamp: at("2026-11-08T00:00:00Z"), cost: 0.5 }),
		replyLine({ provider: "google", timestamp: at("2026-11-09T00:00:01Z"), cost: 300 }),
	],
	"--home--/notes.txt": [replyLine({ provider: "openai", timestamp: at("2026-11-08T00:00:00Z"), cost: 9 })],
};

test("one read lists the asked providers' replies from the cutoff up to, not including, the end, in root and delegate sessions alike", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const root = yield* sessionsWith("mixed", mixed);
			const replies = yield* repliesBetween({ root, providers: ["google", "openai", "mistral"], since, until });

			expect(Arr.sort(replies, byCost)).toEqual([
				{ provider: "google", timestamp: at("2026-11-02T00:00:00Z"), cost: 0.25 },
				{ provider: "openai", timestamp: at("2026-11-08T00:00:00Z"), cost: 0.5 },
				{ provider: "openai", timestamp: at("2026-11-01T00:00:00Z"), cost: 1.25 },
				{ provider: "openai", timestamp: DateTime.toEpochMillis(since), cost: 2 },
				{ provider: "openai", timestamp: DateTime.toEpochMillis(until) - 1, cost: 3 },
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const ultraLine = (model: string, usage: string) =>
	`{"type":"message","message":{"role":"assistant","provider":"google-ai-ultra","model":"${model}","timestamp":${at("2026-11-01T00:00:00Z")},"usage":{${usage}}}}`;

test("a google-ai-ultra reply stored at no cost is priced at google's list price for its tokens", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const root = yield* sessionsWith("ultra", {
				"one.jsonl": [
					ultraLine(
						"gemini-4-neon",
						`"input":1000000,"output":100000,"cacheRead":2000000,"cacheWrite":0,"cost":{"total":0}`,
					),
					ultraLine("gemini-4-neon", `"input":1000000,"cost":{"total":0}`),
				],
			});

			const replies = yield* repliesBetween({ root, providers: ["google-ai-ultra"], since, until });

			expect(Arr.map(replies, ({ cost }) => cost)).toEqual([4.8, 3]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a session file last written before the cutoff is not read", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const line = replyLine({ provider: "openai", timestamp: at("2026-11-01T00:00:00Z"), cost: 3 });
			const root = yield* sessionsWith("stale", { "old.jsonl": [line], "new.jsonl": [line] });
			const longAgo = DateTime.toDate(DateTime.makeUnsafe("2026-09-01T00:00:00Z"));
			const lately = DateTime.toDate(DateTime.makeUnsafe("2026-11-01T00:00:00Z"));

			yield* fs.utimes(`${root}/old.jsonl`, longAgo, longAgo);
			yield* fs.utimes(`${root}/new.jsonl`, lately, lately);

			const replies = yield* repliesBetween({ root, providers: ["openai"], since, until });

			expect(replies).toEqual([{ provider: "openai", timestamp: at("2026-11-01T00:00:00Z"), cost: 3 }]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a missing sessions folder fails with its path", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const absent = `${scratch}/absent`;
			const got = yield* Effect.flip(repliesBetween({ root: absent, providers: ["openai"], since, until }));

			expect(got.path).toBe(absent);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
