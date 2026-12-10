import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { writeAtomic } from "#src/client/files/index.ts";
import { agentDir, repliesBetween } from "#src/client/pi/index.ts";
import { escaped } from "#src/primitives/text.ts";

interface UsageEntry {
	readonly timestamp: number;
	readonly provider: string;
	readonly usd: number;
}

interface Estimate {
	readonly usd: number;
	readonly replies: number;
}

interface Backfill {
	readonly startMs: number;
	readonly rows: ReadonlyArray<UsageEntry>;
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

const lastDateMillis = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

const isDateMillis = (millis: number) => millis <= lastDateMillis;

const decimal = String.raw`-?\d+(?:\.\d+)?(?:e[+-]\d+)?`;

const linesFor = (provider: string) => new RegExp(`^(${epochMillis})\t(${provider})\t(${decimal})\n`, "gmu");

const entryLines = linesFor(String.raw`[^\t\r\n]+`);

const askedLines = (providers: ReadonlyArray<string>) => linesFor(Arr.join(Arr.map(providers, escaped), "|"));

const startLine = new RegExp(`^#start\t(?<startMs>${epochMillis})\n`, "u");

const dayFile = /^\d{4}-\d{2}-\d{2}\.tsv$/u;

const backfillFile = "backfill.tsv";

const noReplies: Estimate = { usd: 0, replies: 0 };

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

const backfillText = ({ startMs, rows }: Backfill) =>
	`#start\t${String(startMs)}\n${Arr.join(Arr.map(rows, lineOf), "")}`;

const backfillIn = (text: string, lines: RegExp): Option.Option<Backfill> =>
	Option.fromNullishOr(startLine.exec(text)?.groups?.["startMs"]).pipe(
		Option.map(Number),
		Option.filter(isDateMillis),
		Option.map((startMs) => ({ startMs, rows: entriesIn(lines)(text) })),
	);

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

interface EstimateRequest<Provider extends string> {
	readonly dir: string;
	readonly sessionsDir: string;
	readonly providers: ReadonlyArray<Provider>;
	readonly since: DateTime.Utc;
	readonly now: DateTime.Utc;
}

const textIfAny = (path: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.readFileString(path).pipe(
			Effect.asSome,
			Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
			Effect.mapError(failedAt(path)),
		),
	);

const dayEntries = (dir: string, names: ReadonlyArray<string>, lines: RegExp) =>
	Effect.map(
		Effect.forEach(names, (name) => textIfAny(`${dir}/${name}`)),
		(texts) => Arr.flatMap(Arr.getSomes(texts), entriesIn(lines)),
	);

const dayFilesIn = (dir: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.readDirectory(dir).pipe(
			Effect.map(Arr.filter((name) => dayFile.test(name))),
			Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(Arr.empty<string>())),
			Effect.mapError(failedAt(dir)),
		),
	);

const store = (path: string, backfill: Backfill) =>
	Effect.mapError(writeAtomic({ path, text: backfillText(backfill), mode: ownerOnly.file }), failedAt(path));

const builtBackfill = ({ dir, sessionsDir, providers, since, now }: EstimateRequest<string>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const days = yield* dayFilesIn(dir);
		const recorded = yield* dayEntries(dir, days, entryLines);

		const startMs = Arr.reduce(recorded, DateTime.toEpochMillis(now), (earliest, { timestamp }) =>
			Math.min(earliest, timestamp),
		);

		const sessionsExist = yield* Effect.mapError(fs.exists(sessionsDir), failedAt(sessionsDir));

		const replies =
			sessionsExist && startMs > DateTime.toEpochMillis(since)
				? yield* Effect.mapError(
						repliesBetween({ root: sessionsDir, providers, since, until: DateTime.makeUnsafe(startMs) }),
						({ path, why }) => UsageLedgerError.make({ path, why }),
					)
				: [];

		const rows = Arr.map(replies, ({ timestamp, provider, cost }) => ({ timestamp, provider, usd: cost }));
		const backfill = { startMs, rows: Arr.filter(rows, readsBack) };

		yield* Effect.mapError(fs.makeDirectory(dir, { recursive: true, mode: ownerOnly.folder }), failedAt(dir));
		yield* store(`${dir}/${backfillFile}`, backfill);

		return backfill;
	});

const savedBackfill = ({
	path,
	text,
	sinceMs,
	lines,
}: {
	readonly path: string;
	readonly text: string;
	readonly sinceMs: number;
	readonly lines: RegExp;
}) =>
	Effect.gen(function* () {
		const backfill = yield* backfillIn(text, lines).pipe(
			Effect.fromOption,
			Effect.mapError(() => UsageLedgerError.make({ path, why: "it does not begin with a #start line" })),
		);

		if (backfill.startMs >= sinceMs) {
			return backfill;
		}

		const emptied = { startMs: backfill.startMs, rows: [] };

		if (text !== backfillText(emptied)) {
			yield* store(path, emptied);
		}

		return emptied;
	});

const estimateOf = (entries: ReadonlyArray<UsageEntry>, provider: string): Estimate =>
	Arr.reduce(entries, noReplies, (total, entry) =>
		entry.provider === provider ? { usd: total.usd + entry.usd, replies: total.replies + 1 } : total,
	);

export const estimateSince = <Provider extends string>(request: EstimateRequest<Provider>) =>
	Effect.gen(function* () {
		const { dir, providers, since } = request;
		const fs = yield* FileSystem.FileSystem;
		const sinceMs = DateTime.toEpochMillis(since);
		const sinceFile = `${DateTime.formatIsoDateUtc(since)}.tsv`;
		const backfillPath = `${dir}/${backfillFile}`;
		const asked = askedLines(providers);

		const saved = yield* textIfAny(backfillPath);

		const backfill = yield* Option.match(saved, {
			onNone: () => builtBackfill(request),
			onSome: (text) => savedBackfill({ path: backfillPath, text, sinceMs, lines: asked }),
		});

		const days = yield* dayFilesIn(dir);
		const current = Arr.filter(days, (name) => name >= sinceFile);
		const expired = Arr.filter(days, (name) => name < sinceFile);
		const recorded = yield* dayEntries(dir, current, asked);

		yield* Effect.forEach(expired, (name) => Effect.ignore(fs.remove(`${dir}/${name}`, { force: true })));

		const liveFrom = Math.max(sinceMs, backfill.startMs);

		const counted = Arr.appendAll(
			Arr.filter(backfill.rows, ({ timestamp }) => timestamp >= sinceMs && timestamp < backfill.startMs),
			Arr.filter(recorded, ({ timestamp }) => timestamp >= liveFrom),
		);

		const totals: Record<string, Estimate> = Rec.fromIterableWith(providers, (provider) => [
			provider,
			estimateOf(counted, provider),
		]);

		return (provider: Provider): Estimate => Option.getOrElse(Rec.get(totals, provider), () => noReplies);
	});
