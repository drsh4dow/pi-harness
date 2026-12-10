import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { estimateSince, recordReply } from "./index.ts";

const scratch = scratchFolder("usage-ledger-client");

const now = DateTime.makeUnsafe("2026-11-10T12:00:00Z");

const since = DateTime.subtract(now, { days: 30 });

const nowMs = DateTime.toEpochMillis(now);

const sinceMs = DateTime.toEpochMillis(since);

const hour = 3_600_000;

interface Reply {
	readonly timestamp: number;
	readonly provider: string;
	readonly usd: number;
}

const sessionLine = ({ timestamp, provider, usd }: Reply) =>
	`{"type":"message","message":{"role":"assistant","provider":"${provider}","timestamp":${timestamp},"usage":{"cost":{"total":${usd}}}}}`;

const ledgerLine = ({ timestamp, provider, usd }: Reply) => `${String(timestamp)}\t${provider}\t${String(usd)}\n`;

const world = (name: string) => ({
	dir: `${scratch}/${name}/usage-ledger`,
	sessionsDir: `${scratch}/${name}/sessions`,
});

type World = ReturnType<typeof world>;

const sessionsHold = ({ sessionsDir }: World, replies: ReadonlyArray<Reply>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.makeDirectory(`${sessionsDir}/delegates`, { recursive: true });
		yield* fs.writeFileString(`${sessionsDir}/delegates/one.jsonl`, Arr.join(Arr.map(replies, sessionLine), "\n"));
		yield* fs.utimes(`${sessionsDir}/delegates/one.jsonl`, DateTime.toDate(now), DateTime.toDate(now));
	});

const recorded = ({ dir }: World, replies: ReadonlyArray<Reply>) =>
	Effect.forEach(replies, (entry) => recordReply({ dir, entry }));

const ledgerHolds = ({ dir }: World, files: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.makeDirectory(dir, { recursive: true });
		yield* Effect.forEach(Rec.toEntries(files), ([name, text]) => fs.writeFileString(`${dir}/${name}`, text));
	});

const lastThirtyDays = { since, now };

const read = (at: World, when: { readonly since: DateTime.Utc; readonly now: DateTime.Utc } = lastThirtyDays) =>
	Effect.map(estimateSince({ ...at, providers: ["google", "openai"], ...when }), (estimateOf) => ({
		google: estimateOf("google"),
		openai: estimateOf("openai"),
	}));

const filesIn = ({ dir }: World) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const names = yield* fs.readDirectory(dir);

		return Arr.sort(names, Order.String);
	});

const backfillOf = ({ dir }: World) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(`${dir}/backfill.tsv`));

const none = { usd: 0, replies: 0 };

const openaiCosting = (timestamp: number, usd: number) => ledgerLine({ timestamp, provider: "openai", usd });

const openaiAt = (timestamp: number) => ledgerLine({ timestamp, provider: "openai", usd: 1 });

const inWorld = <Value, Failure>(run: Effect.Effect<Value, Failure, FileSystem.FileSystem>) =>
	run.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

test("a recorded reply lands as one line of its UTC day's file, in a folder made on the way, and reads back", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("recorded");
			const fs = yield* FileSystem.FileSystem;
			const lateNight = Date.UTC(2026, 10, 9, 23, 59, 59, 999);

			yield* recorded(at, [
				{ timestamp: lateNight, provider: "openai", usd: 0.125 },
				{ timestamp: lateNight + 1, provider: "openai", usd: 1e-7 },
				{ timestamp: lateNight + 2, provider: "google", usd: 2 },
				{ timestamp: lateNight + 3, provider: "ultra-a", usd: 40 },
			]);

			const firstDay = yield* fs.readFileString(`${at.dir}/2026-11-09.tsv`);
			const nextDay = yield* fs.readFileString(`${at.dir}/2026-11-10.tsv`);
			const estimates = yield* read(at);

			expect(firstDay).toBe(`${String(lateNight)}\topenai\t0.125\n`);
			expect(nextDay).toBe(
				`${String(lateNight + 1)}\topenai\t1e-7\n${String(lateNight + 2)}\tgoogle\t2\n${String(lateNight + 3)}\tultra-a\t40\n`,
			);
			expect(estimates).toEqual({ google: { usd: 2, replies: 1 }, openai: { usd: 0.125 + 1e-7, replies: 2 } });
		}),
	));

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
	{ name: "a timestamp past year 9999", timestamp: Date.UTC(10_000, 0, 1), provider: "openai", usd: 1 },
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

test("a reply in the last millisecond of year 9999 lands in that day's file and reads back", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("last-day");
			const fs = yield* FileSystem.FileSystem;
			const last = DateTime.makeUnsafe(Date.UTC(9999, 11, 31, 23, 59, 59, 999));
			const lastMs = DateTime.toEpochMillis(last);

			yield* recorded(at, [{ timestamp: lastMs, provider: "openai", usd: 1 }]);

			const day = yield* fs.readFileString(`${at.dir}/9999-12-31.tsv`);
			const estimateOf = yield* estimateSince({ ...at, providers: ["openai"], since: last, now: last });

			expect(day).toBe(`${String(lastMs)}\topenai\t1\n`);
			expect(estimateOf("openai")).toEqual({ usd: 1, replies: 1 });
		}),
	));

test("an estimate counts the reply at the cutoff millisecond and not the one a millisecond before", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("cutoff");

			yield* recorded(at, [
				{ timestamp: sinceMs - 1, provider: "openai", usd: 100 },
				{ timestamp: sinceMs, provider: "openai", usd: 0.25 },
				{ timestamp: sinceMs + 1, provider: "openai", usd: 0.5 },
			]);

			const estimates = yield* read(at);

			expect(estimates).toEqual({ google: none, openai: { usd: 0.75, replies: 2 } });
		}),
	));

test("an estimate counts a provider by its whole name, read as plain text", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("whole-name");
			const names = ["openai", "openai-codex", "my-openai", "c++", "c"];

			yield* recorded(
				at,
				Arr.map(names, (provider) => ({ timestamp: nowMs - hour, provider, usd: 1 })),
			);

			const estimateOf = yield* estimateSince({ ...at, providers: ["openai", "c++"], since, now });

			expect([estimateOf("openai"), estimateOf("c++")]).toEqual([
				{ usd: 1, replies: 1 },
				{ usd: 1, replies: 1 },
			]);
		}),
	));

test("the first read fills in, from the sessions, only the replies older than the first one recorded", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("live-first");
			const first = { timestamp: nowMs - 2 * hour, provider: "openai", usd: 1 };
			const second = { timestamp: nowMs - hour, provider: "google", usd: 2 };
			const older = { timestamp: nowMs - 3 * hour, provider: "openai", usd: 4 };
			const tooOld = { timestamp: sinceMs - 1, provider: "openai", usd: 100 };
			const unasked = { timestamp: nowMs - 3 * hour, provider: "ultra-a", usd: 100 };

			yield* recorded(at, [second, first]);
			yield* sessionsHold(at, [tooOld, older, unasked, first, second]);

			const estimates = yield* read(at);
			const backfill = yield* backfillOf(at);

			expect(estimates).toEqual({ google: { usd: 2, replies: 1 }, openai: { usd: 5, replies: 2 } });
			expect(backfill).toBe(`#start\t${String(first.timestamp)}\n${String(older.timestamp)}\topenai\t4\n`);
		}),
	));

test("a reply the first read found in the sessions is counted once when it lands in the ledger afterwards", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("in-flight");
			const inFlight = { timestamp: nowMs - 5, provider: "openai", usd: 1 };
			const later = { timestamp: nowMs + 5, provider: "openai", usd: 2 };

			yield* sessionsHold(at, [inFlight]);

			const first = yield* read(at);

			yield* recorded(at, [inFlight, later]);
			yield* sessionsHold(at, [inFlight, later, { timestamp: nowMs - 9, provider: "openai", usd: 100 }]);

			const second = yield* read(at, { since, now: DateTime.add(now, { minutes: 1 }) });
			const backfill = yield* backfillOf(at);

			expect(first).toEqual({ google: none, openai: { usd: 1, replies: 1 } });
			expect(second).toEqual({ google: none, openai: { usd: 3, replies: 2 } });
			expect(backfill).toBe(`#start\t${String(nowMs)}\n${String(inFlight.timestamp)}\topenai\t1\n`);
		}),
	));

test("a later read counts a backfilled reply at its cutoff millisecond and drops it a millisecond after", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("backfill-cutoff");
			const backfilled = nowMs - hour;

			yield* sessionsHold(at, [{ timestamp: backfilled, provider: "openai", usd: 1 }]);
			yield* read(at);

			const atCutoff = yield* read(at, { since: DateTime.makeUnsafe(backfilled), now });
			const pastCutoff = yield* read(at, { since: DateTime.makeUnsafe(backfilled + 1), now });

			expect(atCutoff).toEqual({ google: none, openai: { usd: 1, replies: 1 } });
			expect(pastCutoff).toEqual({ google: none, openai: none });
		}),
	));

test("once the backfill has aged out it shrinks to its start line, and the sessions are never read again", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("aged-out");
			const later = DateTime.add(now, { days: 31 });
			const unrecorded = { timestamp: DateTime.toEpochMillis(later) - hour, provider: "openai", usd: 100 };

			yield* sessionsHold(at, [{ timestamp: nowMs - hour, provider: "openai", usd: 1 }]);

			const first = yield* read(at);
			const filled = yield* backfillOf(at);

			yield* sessionsHold(at, [unrecorded]);

			const laterWindow = { since: DateTime.subtract(later, { days: 30 }), now: later };
			const kept = { timestamp: DateTime.toEpochMillis(later) - 2 * hour, provider: "openai", usd: 2 };

			yield* recorded(at, [kept]);

			const second = yield* read(at, laterWindow);
			const shrunk = yield* backfillOf(at);
			const fs = yield* FileSystem.FileSystem;

			yield* fs.remove(at.sessionsDir, { recursive: true });
			yield* fs.writeFileString(at.sessionsDir, "a file where the sessions folder belongs");

			const third = yield* read(at, laterWindow);
			const stillShrunk = yield* backfillOf(at);

			expect(first).toEqual({ google: none, openai: { usd: 1, replies: 1 } });
			expect(filled).toBe(`#start\t${String(nowMs)}\n${String(nowMs - hour)}\topenai\t1\n`);
			expect(second).toEqual({ google: none, openai: { usd: 2, replies: 1 } });
			expect(shrunk).toBe(`#start\t${String(nowMs)}\n`);
			expect(third).toEqual(second);
			expect(stillShrunk).toBe(shrunk);
		}),
	));

test("a line that is malformed or cut short is skipped, and the lines around it still count", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("malformed");
			const good = (usd: number) => ledgerLine({ timestamp: nowMs - hour, provider: "openai", usd });

			const day = Arr.join(
				[
					good(1),
					"not a line\n",
					`${String(nowMs - hour)}\topenai\n`,
					`${String(nowMs - hour)}\topenai\t1\textra\n`,
					`yesterday\topenai\t100\n`,
					`${String(nowMs - hour)}\topenai\tNaN\n`,
					`${String(nowMs - hour)}\topenai\t1e+999\n`,
					`${String(nowMs - hour)}\topenai\t1e999\n`,
					`${String(nowMs - hour)}.5\topenai\t100\n`,
					`-${String(nowMs - hour)}\topenai\t100\n`,
					`99999999999999999\topenai\t100\n`,
					`${String(nowMs - hour)}\t\t100\n`,
					"\n",
					good(2),
					`${String(nowMs - hour)}\topenai\t10`,
				],
				"",
			);

			yield* ledgerHolds(at, {
				"2026-11-10.tsv": day,
				"backfill.tsv": `#start\t${String(nowMs - 2 * hour)}\nnot a line\n${String(nowMs - 3 * hour)}\tgoogle\t4\n${String(nowMs - 3 * hour)}\tgoogle\t40`,
			});

			const estimates = yield* read(at);

			expect(estimates).toEqual({ google: { usd: 4, replies: 1 }, openai: { usd: 3, replies: 2 } });
		}),
	));

test("a day file line with a timestamp no date holds neither counts nor moves the backfill's start", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("out-of-range");

			yield* ledgerHolds(at, {
				"2026-11-10.tsv": `-99999999999999999\topenai\t1\n99999999999999999\topenai\t1\n0.5\topenai\t1\n`,
			});

			const estimates = yield* read(at);
			const backfill = yield* backfillOf(at);

			expect(estimates).toEqual({ google: none, openai: none });
			expect(backfill).toBe(`#start\t${String(nowMs)}\n`);
		}),
	));

test("a backfill counts its rows from the cutoff up to, not including, its start, and the day files count from its start", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("backfill-bounds");
			const startMs = nowMs - hour;
			yield* ledgerHolds(at, {
				"backfill.tsv": `#start\t${String(startMs)}\n${openaiCosting(sinceMs - 1, 100)}${openaiCosting(sinceMs, 1)}${openaiCosting(startMs - 1, 2)}${openaiCosting(startMs, 100)}`,
				"2026-11-10.tsv": `${openaiCosting(startMs - 1, 100)}${openaiCosting(startMs, 4)}`,
			});

			const estimates = yield* read(at);

			expect(estimates).toEqual({ google: none, openai: { usd: 7, replies: 3 } });
		}),
	));

test("a reply recorded while the first read is still reading the sessions is counted", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("during-backfill");
			const fs = yield* FileSystem.FileSystem;
			const slowSession = `${at.sessionsDir}/slow.jsonl`;
			const older = { timestamp: nowMs - hour, provider: "openai", usd: 1 };
			const meanwhile = { timestamp: nowMs + 1, provider: "openai", usd: 2 };

			yield* fs.makeDirectory(at.sessionsDir, { recursive: true });
			yield* spawned({ command: ["mkfifo", slowSession] });
			yield* fs.utimes(slowSession, DateTime.toDate(now), DateTime.toDate(now));

			const reading = yield* Effect.forkChild(read(at));

			yield* Effect.scoped(
				Effect.gen(function* () {
					const session = yield* fs.open(slowSession, { flag: "w" });

					yield* recorded(at, [meanwhile]);
					yield* session.write(new TextEncoder().encode(sessionLine(older)));
				}),
			);

			const estimates = yield* Fiber.join(reading);

			expect(estimates).toEqual({ google: none, openai: { usd: 3, replies: 2 } });
		}),
	));

test("when a recorded reply is older than the cutoff, the first read starts the backfill there and reads no sessions", () =>
	inWorld(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const at = world("old-ledger");
			const oldest = sinceMs - 13 * hour;

			yield* ledgerHolds(at, { "2026-10-10.tsv": openaiAt(oldest), "2026-10-12.tsv": openaiAt(nowMs - hour) });
			yield* fs.writeFileString(at.sessionsDir, "a file where the sessions folder belongs");

			const estimates = yield* read(at);
			const backfill = yield* backfillOf(at);

			expect(estimates).toEqual({ google: none, openai: { usd: 1, replies: 1 } });
			expect(backfill).toBe(`#start\t${String(oldest)}\n`);
		}),
	));

test("an aged-out backfill holding only lines that do not parse still shrinks to its start line", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("aged-out-malformed");

			yield* ledgerHolds(at, { "backfill.tsv": `#start\t${String(sinceMs - 1)}\nnot a line\n` });
			yield* read(at);

			const backfill = yield* backfillOf(at);

			expect(backfill).toBe(`#start\t${String(sinceMs - 1)}\n`);
		}),
	));

test("a sessions folder that cannot be listed fails the first read with its path", () =>
	inWorld(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const at = world("sessions-unlistable");

			yield* fs.makeDirectory(`${scratch}/sessions-unlistable`, { recursive: true });
			yield* fs.writeFileString(at.sessionsDir, "a file where the sessions folder belongs");

			const failed = yield* Effect.flip(read(at));

			expect({ tag: failed._tag, path: failed.path }).toEqual({ tag: "UsageLedgerError", path: at.sessionsDir });
		}),
	));

test("a read removes the day files older than the cutoff's day and nothing else", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("pruned");

			yield* ledgerHolds(at, {
				"2026-09-30.tsv": openaiAt(sinceMs - 11 * 24 * hour),
				"2026-10-10.tsv": openaiAt(sinceMs - 13 * hour),
				"2026-10-11.tsv": openaiAt(sinceMs - hour),
				"2026-10-12.tsv": openaiAt(sinceMs + 13 * hour),
				"backfill.tsv": `#start\t${String(sinceMs - 40 * 24 * hour)}\n`,
				"notes.txt": "kept",
			});

			const estimates = yield* read(at);
			const left = yield* filesIn(at);

			expect(estimates).toEqual({ google: none, openai: { usd: 1, replies: 1 } });
			expect(left).toEqual(["2026-10-11.tsv", "2026-10-12.tsv", "backfill.tsv", "notes.txt"]);
		}),
	));

test("with no sessions folder and no ledger folder, the first read counts nothing and still marks the backfill done", () =>
	inWorld(
		Effect.gen(function* () {
			const at = world("fresh");
			const estimates = yield* read(at);
			const backfill = yield* backfillOf(at);

			expect(estimates).toEqual({ google: none, openai: none });
			expect(backfill).toBe(`#start\t${String(nowMs)}\n`);
		}),
	));

test("a file where the ledger folder belongs fails the read with the path it could not read", () =>
	inWorld(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const at = world("unreadable");

			yield* fs.makeDirectory(`${scratch}/unreadable`, { recursive: true });
			yield* fs.writeFileString(at.dir, "a file where the folder belongs");

			const failed = yield* Effect.flip(read(at));

			expect({ tag: failed._tag, path: failed.path }).toEqual({
				tag: "UsageLedgerError",
				path: `${at.dir}/backfill.tsv`,
			});
		}),
	));

test("a backfill file without a start line a date holds fails the read instead of counting from a guess", () =>
	inWorld(
		Effect.forEach([`${String(nowMs - hour)}\topenai\t1\n`, "#start\t99999999999999999\n"], (text, index) =>
			Effect.gen(function* () {
				const at = world(`headless-${String(index)}`);

				yield* ledgerHolds(at, { "backfill.tsv": text });

				const failed = yield* Effect.flip(read(at));

				expect({ tag: failed._tag, path: failed.path }).toEqual({
					tag: "UsageLedgerError",
					path: `${at.dir}/backfill.tsv`,
				});
			}),
		),
	));
