import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Act, type Row, runRow } from "#src/features/owned-work/ledger/ledger.fixture.ts";
import { exit, sessionRoot } from "#src/features/owned-work/ledger/world.fixture.ts";
import { messageOf } from "#src/features/owned-work/session/index.ts";
import { Outcome, WorkRef } from "#src/features/owned-work/work.ts";
import { Waiting } from "./index.ts";
import {
	peekStarts,
	together,
	waitEnds,
	waitReturns,
	waitStarts,
	waitStops,
	waitTimedOut,
	waitToolReturns,
	waitsBlocking,
} from "./wait.fixture.ts";

const { Hook, Start, Answer, End, TurnEnds, Wakes } = Act;

const runs = Hook({ event: "run starts" });

const fired = (ref: string) => `${ref} fired 0 (log watch.log): tail`;

const stillRun = (refs: string) => `${refs} still run. End your turn and each result wakes you.`;

const repeatRefused = (refs: string) =>
	`refused: Your last wait timed out. Still running: ${refs}. End your turn and each result wakes you.`;

const short = 0.05;

const wouldHang = 3600;

const timesOut = (refs: string) => waitToolReturns({ timeout: short, expect: `none | ${stillRun(refs)}` });

const messageQueued =
	"A message from the human is queued. If it does not follow this reply, end your turn to receive it.";

const repeatRows: ReadonlyArray<Row> = [
	{
		name: "a slow Neon runner finishes an hour after a group wait times out and wakes its parent with both answers",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "delegate", group: "candidates" }),
			Start({ kind: "delegate", group: "candidates", onAntigravity: true }),
			timesOut("group-2"),
			Answer({ terminal: "t1", text: "first", end: exit(0) }),
			waitToolReturns({ timeout: wouldHang, expect: repeatRefused("group-2") }),
			TurnEnds({ expect: "idle: group-2, delegate-3" }),
			Hook({ event: "goes idle" }),
			Act.Pause({ ms: 3_600_000 }),
			Act.Killed({ expect: [] }),
			Wakes({ expect: [] }),
			Answer({ terminal: "t2", text: "last", end: exit(0) }),
			Wakes({ expect: ["group-2 [delegate-1 done: first, delegate-3 done: last]"] }),
			TurnEnds({ expect: "finish: " }),
		],
	},
	{
		name: "after a wait times out, explicit cancellation still stops the Neon worker",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", onAntigravity: true }),
			timesOut("delegate-1"),
			Act.Cancel({ refs: ["delegate-1"], expect: "delegate-1 failed: cancelled by your cancel call" }),
			Act.Killed({ expect: ["t1"] }),
			TurnEnds({ expect: "idle: " }),
		],
	},
	{
		name: "a wait that timed out tells the agent to end its turn, and a wait right after it, for every job or for named ones, is refused at once",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			timesOut("watch-1"),
			waitToolReturns({ timeout: wouldHang, expect: repeatRefused("watch-1") }),
			waitToolReturns({ of: ["watch-1"], timeout: wouldHang, expect: repeatRefused("watch-1") }),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
	{
		name: "a wait after a timed-out one waits again once a job started since",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			timesOut("watch-1"),
			Start({ kind: "watch", name: "lint" }),
			timesOut("watch-1, watch-2"),
			End({ terminal: "t1", end: exit(0) }),
			End({ terminal: "t2", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}; ${fired("watch-2")}` }),
		],
	},
	{
		name: "a wait after a timed-out one waits again once a job settled since, and returns its result",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "watch", name: "lint" }),
			timesOut("watch-1, watch-2"),
			End({ terminal: "t1", end: exit(0) }),
			waitStarts(["watch-2"]),
			waitStops,
			waitReturns(`${fired("watch-1")} | running watch-2`),
			End({ terminal: "t2", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-2")}` }),
		],
	},
	{
		name: "a result that settles as a wait times out returns at once in the next wait",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "watch", name: "lint" }),
			End({ terminal: "t1", end: exit(0) }),
			waitTimedOut,
			waitStarts(),
			waitReturns(`${fired("watch-1")} | running watch-2`),
			End({ terminal: "t2", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-2")}` }),
		],
	},
	{
		name: "a wait after a timed-out one waits again in the agent's next run",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			timesOut("watch-1"),
			runs,
			timesOut("watch-1"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
	{
		name: "a wait after one the human stopped with Escape waits again",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			waitToolReturns({ timeout: wouldHang, stoppedBy: "escape", expect: `none | ${stillRun("watch-1")}` }),
			timesOut("watch-1"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
	{
		name: "a wait after one a queued message stopped waits again",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			waitToolReturns({
				timeout: wouldHang,
				stoppedBy: "message",
				expect: `none | ${stillRun("watch-1")} ${messageQueued}`,
			}),
			timesOut("watch-1"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
];

const rows: ReadonlyArray<Row> = [
	{
		name: "a wait returns at once with a result that settled before it, and the turn's end does not deliver it again",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			End({ terminal: "t1", end: exit(0) }),
			waitStarts(),
			waitReturns(`${fired("watch-1")} | running none`),
			TurnEnds({ expect: "finish: " }),
		],
	},
	{
		name: "a wait returns at once when the agent holds nothing that runs",
		role: "worker",
		acts: [runs, Start({ kind: "serve" }), waitStarts(), waitReturns("none | running none")],
	},
	{
		name: "a wait blocks until a job it holds settles, then returns that result and names the job still running",
		role: "root",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "delegate" }),
			waitStarts(),
			waitsBlocking(1),
			Answer({ terminal: "t2", text: "built", end: exit(0) }),
			waitReturns("delegate-2 done: built | running watch-1"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
	{
		name: "a wait for named jobs ignores another job's settle, then returns every result due",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "watch", name: "lint" }),
			waitStarts(["watch-2"]),
			End({ terminal: "t1", end: exit(0) }),
			waitsBlocking(1),
			End({ terminal: "t2", end: exit(0) }),
			waitReturns(`${fired("watch-1")}; ${fired("watch-2")} | running none`),
			TurnEnds({ expect: "finish: " }),
		],
	},
	{
		name: "a stopped wait for named jobs names only those of them still running",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "watch", name: "lint" }),
			waitStarts(["watch-2"]),
			waitStops,
			waitReturns("none | running watch-2"),
			End({ terminal: "t1", end: exit(0) }),
			End({ terminal: "t2", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}; ${fired("watch-2")}` }),
		],
	},
	{
		name: "a stopped wait names the jobs still running, and a result that settles after it wakes the agent at the turn's end",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			waitStarts(),
			waitStops,
			waitReturns("none | running watch-1"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
	{
		name: "a wait for a job the agent does not hold is refused",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "delegate", group: "review" }),
			waitStarts(["delegate-9"]),
			waitReturns("no work is called delegate-9"),
			waitStarts(["delegate-1"]),
			waitReturns("delegate-1: group-2 holds it"),
			Answer({ terminal: "t1", text: "built", end: exit(0) }),
			TurnEnds({ expect: "continue: group-2 [delegate-1 done: built]" }),
		],
	},
	{
		name: "a job that settles as its wait returns reaches the agent exactly once, in the wait's reply or in a wake",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			waitStarts(),
			together(waitStops, End({ terminal: "t1", end: exit(0) })),
			waitEnds,
			Hook({ event: "goes idle" }),
		],
	},
	{
		name: "a peek blocks until a job it is for settles and names it, every peek after it names it again, and the turn's end still delivers its result",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			Start({ kind: "watch", name: "lint" }),
			peekStarts(["watch-2"]),
			End({ terminal: "t1", end: exit(0) }),
			waitsBlocking(1),
			End({ terminal: "t2", end: exit(0) }),
			waitReturns("ready watch-1, watch-2 | running none"),
			peekStarts(),
			waitReturns("ready watch-1, watch-2 | running none"),
			TurnEnds({ expect: `continue: ${fired("watch-1")}; ${fired("watch-2")}` }),
		],
	},
	{
		name: "a job that settles under a peek whose agent went idle still wakes the agent, and the peek then finds nothing left",
		role: "root",
		acts: [
			runs,
			Start({ kind: "watch" }),
			peekStarts(),
			Hook({ event: "goes idle" }),
			End({ terminal: "t1", end: exit(0) }),
			waitReturns("ready none | running none"),
			Wakes({ expect: [fired("watch-1")] }),
		],
	},
	{
		name: "a stopped peek names the jobs still running, and a peek for a job the agent does not hold is refused",
		role: "worker",
		acts: [
			runs,
			Start({ kind: "watch" }),
			peekStarts(),
			waitStops,
			waitReturns("ready none | running watch-1"),
			peekStarts(["watch-9"]),
			waitReturns("no work is called watch-9"),
			End({ terminal: "t1", end: exit(0) }),
			TurnEnds({ expect: `continue: ${fired("watch-1")}` }),
		],
	},
];

test.each([...rows, ...repeatRows])("$name", (row) => Effect.runPromise(runRow(row)));

test.each([
	{
		name: "that found a result while other work runs names both and tells the agent to end its turn",
		peeked: { ready: ["watch-1"], running: ["watch-2"] },
		messagePending: false,
		note: "watch-1 settled, and each result reaches you once you end your turn. watch-2 still run. End your turn and each result wakes you.",
	},
	{
		name: "with nothing to wait for says so",
		peeked: { ready: [], running: [] },
		messagePending: false,
		note: "No result waits, and nothing you waited for runs.",
	},
])("a peek $name", ({ peeked, messagePending, note }) => {
	const refs = { ready: Arr.map(peeked.ready, WorkRef), running: Arr.map(peeked.running, WorkRef) };

	expect<object>(Waiting.peekOut(refs, messagePending)).toEqual({ ...peeked, messagePending, note });
});

test("each result in a wait's reply reads exactly as its wake does", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const settled = {
				ref: WorkRef("watch-1"),
				who: { kind: "watch" as const, name: "nap", command: "sleep 15" },
				outcome: Outcome.Fired({ exitCode: 0, tail: "napped" }),
				log: Option.some("nap.log"),
			};

			const wake = yield* messageOf(settled);
			const reply = yield* Waiting.reply({ results: [settled], running: [] }, false);

			expect(reply.content).toEqual([{ type: "text", text: wake.content }]);
		}),
	));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet())));
