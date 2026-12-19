import { expect, test } from "bun:test";

import { type FastMode, applyFast, currentFastMode } from "./index.ts";

const now = Date.parse("2026-07-04T14:12:34.567Z");
const off: FastMode = { kind: "off" };
const session: FastMode = { kind: "session" };
const timed: FastMode = { kind: "until", deadline: Date.parse("2026-07-04T16:12:34.567Z") };

test("a bare command toggles the session and turns a timer off", () => {
	expect(applyFast({ mode: off, args: "", now }).mode).toEqual(session);
	expect(applyFast({ mode: session, args: "  ", now }).mode).toEqual(off);
	expect(applyFast({ mode: timed, args: "", now }).mode).toEqual(off);
});

test("off cancels either kind of fast mode and stays off", () => {
	for (const mode of [timed, session, off]) {
		expect(applyFast({ mode, args: "off", now })).toMatchObject({ kind: "ok", mode: off });
	}
});

test("status shows the active setting without extending it", () => {
	const args = "status";

	expect(applyFast({ mode: off, args, now }).message).toContain("off");
	expect(applyFast({ mode: session, args, now }).message).toContain("session");
	expect(applyFast({ mode: timed, args, now })).toMatchObject({ kind: "ok", mode: timed });
	expect(applyFast({ mode: timed, args, now }).message).toContain("until");
	expect(applyFast({ mode: off, args: "until 17:00 PST", now }).message).toContain("2026-07-04 17:00:00.000-08:00");
});

test("expiry takes effect at the deadline, including for status and the next toggle", () => {
	const deadline = Date.parse("2026-07-04T16:12:34.567Z");

	expect(currentFastMode({ mode: timed, now: deadline - 1 })).toEqual(timed);
	expect(currentFastMode({ mode: timed, now: deadline })).toEqual(off);
	expect(currentFastMode({ mode: timed, now: deadline + 1 })).toEqual(off);
	expect(currentFastMode({ mode: session, now: deadline })).toEqual(session);
	expect(applyFast({ mode: timed, args: "status", now: deadline }).mode).toEqual(off);
	expect(applyFast({ mode: timed, args: "", now: deadline }).mode).toEqual(session);
});

test("invalid timestamps fail closed and never prevent turning fast mode off", () => {
	for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, 1e20]) {
		expect(currentFastMode({ mode: { kind: "until", deadline: invalid }, now })).toEqual(off);
		expect(applyFast({ mode: off, args: "2h", now: invalid }).mode).toEqual(off);
		expect(applyFast({ mode: session, args: "OFF", now: invalid }).mode).toEqual(off);
	}
});

test("durations replace the prior setting and start at the supplied instant", () => {
	expect(applyFast({ mode: session, args: "2h", now }).mode).toEqual(timed);
	expect(applyFast({ mode: timed, args: " 15m ", now }).mode).toEqual({
		kind: "until",
		deadline: Date.parse("2026-07-04T14:27:34.567Z"),
	});
	expect(applyFast({ mode: off, args: "24h", now }).mode).toEqual({
		kind: "until",
		deadline: Date.parse("2026-07-05T14:12:34.567Z"),
	});
});

test("an omitted zone uses the system clock's calendar date", () => {
	const localNoon = Date.parse("2026-07-04T12:00:00");

	expect(applyFast({ mode: off, args: "until 17:00", now: localNoon }).mode).toEqual({
		kind: "until",
		deadline: Date.parse("2026-07-04T17:00:00"),
	});
});

const zones = [
	{ zone: "UTC", end: "2026-07-04T17:00:00Z" },
	{ zone: "EST", end: "2026-07-04T22:00:00Z" },
	{ zone: "EDT", end: "2026-07-04T21:00:00Z" },
	{ zone: "CST", end: "2026-07-04T23:00:00Z" },
	{ zone: "CDT", end: "2026-07-04T22:00:00Z" },
	{ zone: "MST", end: "2026-07-05T00:00:00Z" },
	{ zone: "MDT", end: "2026-07-04T23:00:00Z" },
	{ zone: "PST", end: "2026-07-05T01:00:00Z" },
	{ zone: "PDT", end: "2026-07-05T00:00:00Z" },
	{ zone: "America/Los_Angeles", end: "2026-07-05T00:00:00Z" },
	{ zone: "Pacific/Kiritimati", end: "2026-07-05T03:00:00Z" },
];

test.each(zones)("17:00 in $zone uses today's date in that zone", ({ zone, end }) => {
	const result = applyFast({ mode: off, args: `until 17:00 ${zone}`, now });

	expect(result.mode).toEqual({ kind: "until", deadline: Date.parse(end) });
	expect(result.kind).toBe("ok");
});

const localDates = [
	{ at: "2026-01-01T00:15Z", args: "until 17:00 PST", end: "2026-01-01T01:00Z" },
	{ at: "2026-01-01T15:00Z", args: "until 17:00 America/Los_Angeles", end: "2026-01-02T01:00Z" },
	{ at: "2026-03-08T05:30Z", args: "until 03:00 America/New_York", end: "2026-03-08T07:00Z" },
	{ at: "2026-11-01T04:30Z", args: "until 02:00 America/New_York", end: "2026-11-01T07:00Z" },
	{ at: "2026-07-04T03:30Z", args: "until 17:00 Asia/Kathmandu", end: "2026-07-04T11:15Z" },
];

test.each(localDates)("$args at $at uses the offset at the deadline", ({ at, args, end }) => {
	expect(applyFast({ mode: session, args, now: Date.parse(at) }).mode).toEqual({
		kind: "until",
		deadline: Date.parse(end),
	});
});

const rejectedTimes = [
	{ at: "2026-03-08T05:30Z", args: "until 02:30 America/New_York" },
	{ at: "2026-11-01T04:30Z", args: "until 01:30 America/New_York" },
	{ at: "2026-11-01T05:45Z", args: "until 01:30 America/New_York" },
	{ at: "2026-04-04T13:30Z", args: "until 01:45 Australia/Lord_Howe" },
	{ at: "2026-07-04T17:00Z", args: "until 17:00 UTC" },
	{ at: "2026-07-05T01:01Z", args: "until 17:00 PST" },
];

test.each(rejectedTimes)("$args at $at is skipped, repeated or no longer in the future", ({ at, args }) => {
	expect(applyFast({ mode: session, args, now: Date.parse(at) })).toMatchObject({ kind: "error", mode: session });
});

const invalid = [
	"0m",
	"-1h",
	"1.5h",
	"25h",
	"1441m",
	"9007199254740993h",
	"2h30m",
	"30",
	"status off",
	"until 24:00 UTC",
	"until 15:60 UTC",
	"until 17:00 IST",
	"until 17:00 Unknown/Place",
	"until 17:00 PST extra",
];

test.each(invalid)("invalid input '%s' leaves the existing timer intact", (args) => {
	expect(applyFast({ mode: timed, args, now })).toMatchObject({ kind: "error", mode: timed });
});
