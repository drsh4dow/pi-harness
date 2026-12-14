import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { VerdictRecord, recordVerdict } from "./index.ts";

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(VerdictRecord));

const readVerdicts = (root: string, { repo, number }: Pick<VerdictRecord, "repo" | "number">) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = `${root}/${repo}/${String(number)}`;
		const names = yield* Effect.orElseSucceed(fs.readDirectory(folder), Arr.empty<string>);
		const files = Arr.sort(Arr.filter(names, Str.endsWith(".json")), Order.String);

		return yield* Effect.forEach(files, (file) =>
			fs.readFileString(`${folder}/${file}`).pipe(Effect.flatMap(decode)),
		);
	});

const recordAt = (head: string): VerdictRecord => ({
	repo: "o/r",
	number: 7,
	head,
	patchId: "p",
	result: "pass",
	verifier: { name: "verifier", session: "s", model: "m" },
	answer: "VERDICT: PASS",
});

test("recordVerdict writes each head to its own file under the pull request folder", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* fs.makeTempDirectoryScoped();

			yield* recordVerdict(root)(recordAt("b"));
			yield* recordVerdict(root)(recordAt("a"));

			const records = yield* readVerdicts(root, { repo: "o/r", number: 7 });

			expect(records).toEqual([recordAt("a"), recordAt("b")]);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));

test("recordVerdict returns the file it wrote, named for the head and the verifier's session", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const root = yield* fs.makeTempDirectoryScoped();
			const file = yield* recordVerdict(root)(recordAt("c0ffee"));
			const records = yield* readVerdicts(root, { repo: "o/r", number: 7 });

			expect({ file, records }).toEqual({ file: `${root}/o/r/7/c0ffee.s.json`, records: [recordAt("c0ffee")] });
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));
