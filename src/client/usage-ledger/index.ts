import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agentDir } from "#src/client/pi/index.ts";

interface UsageEntry {
	readonly timestamp: number;
	readonly provider: string;
	readonly usd: number;
}

class UsageLedgerError extends Schema.TaggedError<UsageLedgerError, { readonly brand: unique symbol }>()(
	"UsageLedgerError",
	{
		path: Schema.String,
		why: Schema.String,
	},
) {
	public override get message() {
		return `${this.path}: ${this.why}`;
	}
}

export const usageLedgerFolder = () => `${agentDir()}/usage-ledger`;

const ownerOnly = { folder: 0o700, file: 0o600 };

const epochMillis = String.raw`\d+`;

const lastDateMillis = 8_640_000_000_000_000;

const isDateMillis = (millis: number) => millis <= lastDateMillis;

const decimal = String.raw`-?\d+(?:\.\d+)?(?:e[+-]\d+)?`;

const linesFor = (provider: string) => new RegExp(`^(${epochMillis})\t(${provider})\t(${decimal})\n`, "gmu");

const entryLines = linesFor(String.raw`[^\t\r\n]+`);

const lineOf = ({ timestamp, provider, usd }: UsageEntry) => `${String(timestamp)}\t${provider}\t${String(usd)}\n`;

const entriesIn =
	(lines: RegExp) =>
	(text: string): ReadonlyArray<UsageEntry> => {
		const matches = Arr.fromIterable(Str.matchAll(lines)(text));

		const entries = Arr.map(matches, ([, timestamp, provider = "", usd]) => ({
			timestamp: Number(timestamp),
			provider,
			usd: Number(usd),
		}));

		return Arr.filter(entries, ({ timestamp, usd }) => isDateMillis(timestamp) && Number.isFinite(usd));
	};

const readsBack = (entry: UsageEntry) => {
	const readBack = Arr.head(entriesIn(entryLines)(lineOf(entry)));

	return Option.exists(
		readBack,
		({ timestamp, provider, usd }) =>
			timestamp === entry.timestamp && provider === entry.provider && usd === entry.usd,
	);
};

const failedAt = (path: string) => (error: PlatformError.PlatformError) =>
	UsageLedgerError.make({ path, why: error.message });

export const recordReply = ({
	dir,
	entry,
}: {
	readonly dir: string;
	readonly entry: UsageEntry;
}): Effect.Effect<void, UsageLedgerError, FileSystem.FileSystem> => {
	if (!readsBack(entry)) {
		return Effect.fail(
			UsageLedgerError.make({ path: dir, why: "the reply's timestamp, provider or cost fits no line" }),
		);
	}

	return Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = `${dir}/${DateTime.formatIsoDateUtc(DateTime.makeUnsafe(entry.timestamp))}.tsv`;

		yield* Effect.mapError(fs.makeDirectory(dir, { recursive: true, mode: ownerOnly.folder }), failedAt(dir));
		yield* Effect.mapError(
			fs.writeFileString(path, lineOf(entry), { flag: "a", mode: ownerOnly.file }),
			failedAt(path),
		);
	});
};
