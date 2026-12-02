import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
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

const SignedReceipt = Schema.Struct({ ...Receipt.fields, signature: Schema.String });

const receiptJson = Schema.fromJsonString(Receipt);

const signedJson = Schema.fromJsonString(SignedReceipt);

export const receiptsFolder = (home: string) => `${home}/.local/state/pi-agent/receipts`;

const secretOf = (folder: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = `${folder}.key`;

		const kept = yield* fs.readFile(path).pipe(
			Effect.asSome,
			Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
		);

		if (Option.isSome(kept)) {
			return kept.value;
		}

		const aside = `${path}.${String(process.pid)}.tmp`;

		yield* fs.makeDirectory(folder, { recursive: true });
		yield* fs.writeFile(aside, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });
		yield* Effect.catchReason(fs.link(aside, path), "PlatformError", "AlreadyExists", () => Effect.void);
		yield* fs.remove(aside);

		return yield* fs.readFile(path);
	});

const signatureOf = (secret: Uint8Array, key: string, receipt: Receipt) =>
	Effect.gen(function* () {
		const json = yield* Schema.encodeEffect(receiptJson)(receipt);
		const signed = new TextEncoder().encode(`${key}\0${json}`);

		const hmac = yield* Effect.promise(() =>
			crypto.subtle.importKey("raw", Uint8Array.from(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
		);

		const mac = yield* Effect.promise(() => crypto.subtle.sign("HMAC", hmac, signed));

		return Buffer.from(mac).toString("hex");
	});

export const receiptOf = (folder: string) => (key: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const secret = yield* secretOf(folder);
		const read = fs.readFileString(`${folder}/${key}.json`);
		const kept = yield* Effect.option(Effect.flatMap(read, Schema.decodeUnknownEffect(signedJson)));

		if (Option.isNone(kept)) {
			return Option.none<Receipt>();
		}

		const { signature, ...receipt } = kept.value;
		const expected = yield* signatureOf(secret, key, receipt);

		return signature === expected ? Option.some(receipt) : Option.none<Receipt>();
	});

export const recordReceipt = (folder: string) => (key: string, receipt: Receipt) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const aside = `${folder}/${key}.${String(process.pid)}.tmp`;
		const secret = yield* secretOf(folder);
		const signature = yield* signatureOf(secret, key, receipt);
		const json = yield* Schema.encodeEffect(signedJson)({ ...receipt, signature });

		yield* fs.makeDirectory(folder, { recursive: true });
		yield* fs.writeFileString(aside, json);
		yield* fs.rename(aside, `${folder}/${key}.json`);
	});
