import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { writeAtomic } from "#src/client/files/index.ts";

export const VerdictResult = Schema.Literals(["pass", "pass+notes", "fail", "incomplete"]);

export type VerdictResult = typeof VerdictResult.Type;

export const VerdictRecord = Schema.Struct({
	repo: Schema.String,
	number: Schema.Finite,
	head: Schema.String,
	patchId: Schema.String,
	result: VerdictResult,
	verifier: Schema.Struct({ name: Schema.String, session: Schema.String, model: Schema.String }),
	answer: Schema.String,
});

export type VerdictRecord = typeof VerdictRecord.Type;

export const verdictsFolder = (home: string) => `${home}/.local/state/pi-agent/verdicts`;

const encode = Schema.encodeEffect(Schema.fromJsonString(VerdictRecord));

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(VerdictRecord));

const folderOf = (root: string, { repo, number }: Pick<VerdictRecord, "repo" | "number">) =>
	`${root}/${repo}/${String(number)}`;

export const verdictsOf = (root: string) => (pr: Pick<VerdictRecord, "repo" | "number">) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = folderOf(root, pr);
		const names = yield* Effect.orElseSucceed(fs.readDirectory(folder), Arr.empty<string>);
		const files = Arr.sort(Arr.filter(names, Str.endsWith(".json")), Order.String);

		const read = yield* Effect.forEach(files, (file) =>
			fs.readFileString(`${folder}/${file}`).pipe(Effect.flatMap(decode), Effect.option),
		);

		return Arr.getSomes(read);
	});

export const recordVerdict = (root: string) => (record: VerdictRecord) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = folderOf(root, record);
		const json = yield* encode(record);

		const file = `${folder}/${record.head}.${record.verifier.session}.json`;

		yield* fs.makeDirectory(folder, { recursive: true });
		yield* writeAtomic({ path: file, text: json });

		return file;
	});
