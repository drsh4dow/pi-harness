import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { type Receipt, receiptOf, recordReceipt } from "./receipts.ts";

const scratch = scratchFolder("receipts-client-test");

const run = <Value, Failure>(body: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	Effect.runPromise(Effect.provide(body, NodeServices.layer));

const receipt: Receipt = {
	command: ["true"],
	repo: `${scratch}/repo/.git`,
	root: `${scratch}/repo`,
	prefix: "",
	tree: "tree",
	passedAt: "2026-01-01T00:00:00.000Z",
	seconds: 1,
	stdout: "ok\n",
	stderr: "",
};

test("recording a receipt deletes the ones last written over 7 days ago and keeps younger ones", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = `${scratch}/pruned`;
			const now = yield* Clock.currentTimeMillis;
			const daysAgo = (days: number) => DateTime.toDate(DateTime.makeUnsafe(now - days * 24 * 60 * 60 * 1000));

			yield* recordReceipt(folder)("old", receipt);
			yield* recordReceipt(folder)("young", receipt);
			yield* fs.utimes(`${folder}/old.json`, daysAgo(8), daysAgo(8));
			yield* fs.utimes(`${folder}/young.json`, daysAgo(6), daysAgo(6));
			yield* recordReceipt(folder)("new", receipt);

			const kept = yield* Effect.forEach(["old", "young", "new"], (key) =>
				Effect.map(receiptOf(folder)(key), Option.isSome),
			);

			expect(kept).toEqual([false, true, true]);
		}),
	));

const cannotList = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
	...fs,
	readDirectory: () => Effect.die("cannot list"),
});

test("a receipt is still recorded when deleting old ones fails", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = `${scratch}/unlisted`;

			yield* Effect.provideService(recordReceipt(folder)("key", receipt), FileSystem.FileSystem, cannotList(fs));

			const kept = yield* receiptOf(folder)("key");

			expect(kept).toEqual(Option.some(receipt));
		}),
	));
