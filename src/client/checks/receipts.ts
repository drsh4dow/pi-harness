import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";

export const Receipt = Schema.Struct({
	command: Schema.Array(Schema.String),
	repo: Schema.String,
	root: Schema.String,
	prefix: Schema.String,
	tree: Schema.String,
	passedAt: Schema.String,
	seconds: Schema.Finite,
	stdout: Schema.String,
	stderr: Schema.String,
});

export type Receipt = typeof Receipt.Type;

const receiptJson = Schema.fromJsonString(Receipt);

export const receiptsFolder = (home: string) => `${home}/.local/state/pi-agent/receipts`;

export const receiptOf = (folder: string) => (key: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => {
		const read = fs.readFileString(`${folder}/${key}.json`);

		return Effect.option(Effect.flatMap(read, Schema.decodeUnknownEffect(receiptJson)));
	});

const keptFor = Duration.toMillis(Duration.days(7));

const pruned = (folder: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const now = yield* Clock.currentTimeMillis;
		const names = yield* fs.readDirectory(folder);

		const prune = (path: string) =>
			Effect.gen(function* () {
				const { mtime } = yield* fs.stat(path);

				if (Option.exists(mtime, (date) => now - date.getTime() > keptFor)) {
					yield* fs.remove(path);
				}
			});

		yield* Effect.forEach(names, (name) => Effect.ignore(prune(`${folder}/${name}`)), {
			concurrency: 16,
			discard: true,
		});
	});

export const recordReceipt = (folder: string) => (key: string, receipt: Receipt) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const json = yield* Schema.encodeEffect(receiptJson)(receipt);
		const nonce = yield* Random.nextInt;
		const target = `${folder}/${key}.json`;
		const temporary = `${folder}/${key}.${String(nonce)}.tmp`;

		yield* fs.makeDirectory(folder, { recursive: true });
		yield* fs.writeFileString(temporary, json).pipe(
			Effect.andThen(fs.rename(temporary, target)),
			Effect.onError(() => Effect.ignore(fs.remove(temporary))),
		);
		yield* Effect.ignoreCause(pruned(folder));
	});
