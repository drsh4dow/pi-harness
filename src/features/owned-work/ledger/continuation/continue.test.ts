import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Rec from "effect/Record";
import type { Static } from "typebox";

import { HcNotice, TerminalAddress } from "#src/client/terminals/index.ts";
import { callerOf, continued, delegate, runtime, started } from "#src/features/owned-work/brief.fixture.ts";
import type { DelegateParams } from "#src/features/owned-work/brief/index.ts";
import { Act, type Row, runRow } from "#src/features/owned-work/ledger/ledger.fixture.ts";
import { drained } from "#src/features/owned-work/ledger/settle.fixture.ts";
import { type World, exit, killed, sessionRoot } from "#src/features/owned-work/ledger/world.fixture.ts";
import type { LedgerState } from "#src/features/owned-work/step.ts";
import { type LedgerError, type Settled, Work, WorkRef } from "#src/features/owned-work/work.ts";

const { Hook, Start, Answer, End, Launched, AgyLaunched, TurnEnds, Delivered, SpawnLevels, Pause, Drive } = Act;

const runs = Hook({ event: "run starts" });

const brief = '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[],"instructions":"Review."}';

const legacyBrief =
	'{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[],"instructions":"Review.","allowPublish":true}';

const stagesLegacyBrief = (terminal: string) =>
	Drive({
		run: (world) => {
			const { id, dir } = world.sessions.get(terminal) ?? { id: "none", dir: "none" };

			return Effect.orDie(world.fs.writeFileString(`${dir}/${id}.delegate-1.brief.json`, legacyBrief));
		},
	});

const publishEnvOf = (terminal: string) =>
	Drive({
		run: (world) =>
			Effect.sync(() => {
				const env = world.specs.get(terminal)?.env ?? {};

				expect({
					role: env["PI_OWNED_WORK_ROLE"],
					granted: Rec.has(env, "PI_OWNED_WORK_PUBLISH"),
				}).toEqual({ role: "leaf", granted: false });
			}),
	});

const legacyGrant = { allowPublish: true };

const withLegacyGrant = (work: Work): Work =>
	Work.$is("Delegate")(work) ? { ...work, brief: { ...work.brief, ...legacyGrant } } : work;

const carriedWithLegacyGrants = Drive({
	run: (world) =>
		world.reload((state): LedgerState => ({
			...state,
			work: new Map(Arr.map([...state.work], ([ref, work]): [WorkRef, Work] => [ref, withLegacyGrant(work)])),
		})),
});

const handedTo = (world: World) => (results: ReadonlyArray<Settled>) =>
	Effect.sync(() => {
		world.delivered.push(...results);
	});

const first = WorkRef("delegate-1");

const onlyFirst = Option.some([first]);

const exitedFirst = HcNotice.Ended({ terminal: TerminalAddress("t1"), end: exit(0) });

const waited = (world: World) =>
	Queue.offer(world.notices, exitedFirst).pipe(
		Effect.andThen(world.ledger.wait(onlyFirst, Effect.never)),
		Effect.flatMap(({ results }) => handedTo(world)(results)),
	);

const cancelled = (world: World) => Effect.flatMap(world.ledger.cancel([first]), handedTo(world));

const continuedWhileRemovalsWait = (settle: (world: World) => Effect.Effect<void, LedgerError>) =>
	Drive({
		run: (world) =>
			Effect.gen(function* () {
				const request = { ref: first, message: Option.some("Use blue."), group: Option.none() };

				yield* world.removals.close;

				const restart = settle(world).pipe(
					Effect.andThen(world.ledger.continuation(request)),
					Effect.flatMap(world.ledger.start),
				);

				const continuing = yield* Effect.forkChild(restart);

				yield* drained(world.inFlight);
				yield* world.removals.open;
				yield* Fiber.join(continuing);
			}).pipe(Effect.orDie),
	});

const continuedOnceSettledBy = (name: string, settle: (world: World) => Effect.Effect<void, LedgerError>): Row => ({
	name: `a delegate continued as soon as ${name} returns keeps the staged files of its new start, however late the first start's cleanup runs`,
	role: "root",
	acts: [
		runs,
		Start({ kind: "delegate", name: "painter" }),
		continuedWhileRemovalsWait(settle),
		Launched({
			terminal: "t2",
			expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Use blue." }),
		}),
		End({ terminal: "t2", end: killed(9) }),
		TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
	],
});

const rows: ReadonlyArray<Row> = [
	continuedOnceSettledBy("its wait", waited),
	continuedOnceSettledBy("its cancel", cancelled),
	{
		name: "a delegate that failed on a provider error wakes with a next that names its continuation, and nothing runs it again until the parent continues it, by default after checking its last tool call",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "slice owner" }),
			Start({ kind: "delegate", name: "scout" }),
			Answer({ terminal: "t1", text: "", stopReason: "error", end: exit(0) }),
			End({ terminal: "t2", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-1 failed: errored: 429 rate limit; delegate-2 failed: oom" }),
			Delivered({
				expect: (sessionIdOf) => [
					{
						ref: "delegate-1",
						kind: "delegate",
						name: "slice owner",
						session: sessionIdOf("t1"),
						outcome: { status: "failed", reason: "errored", detail: "429 rate limit" },
						next: 'call delegate with continues "delegate-1" to run it again in its own session',
					},
					{
						ref: "delegate-2",
						kind: "delegate",
						name: "scout",
						session: sessionIdOf("t2"),
						outcome: { status: "failed", reason: "oom", detail: "signal 9 with no exit code" },
					},
				],
			}),
			Pause({ ms: 100 }),
			SpawnLevels({ expect: ["delegate-1 at level 2", "delegate-2 at level 2"] }),
			Start({ kind: "delegate", continues: "delegate-1" }),
			Launched({
				terminal: "t3",
				expect: (sessionIdOf) => ({
					session: sessionIdOf("t1"),
					brief,
					message:
						"You run again in your own session. If your last turn ended in a tool call, check what that call already did, such as the files it changed or the commands it started, before you run it again. Then finish your task.",
				}),
			}),
			End({ terminal: "t3", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-3 failed: oom" }),
		],
	},
	{
		name: "a finished delegate takes a follow-up in its own session, with its brief and the new message, and wakes under its name and session",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "slice owner" }),
			Launched({
				terminal: "t1",
				expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Review it." }),
			}),
			Answer({ terminal: "t1", text: "built", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: built" }),
			Start({ kind: "delegate", continues: "delegate-1", message: "Also update the docs." }),
			Launched({
				terminal: "t2",
				expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Also update the docs." }),
			}),
			End({ terminal: "t2", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
			Delivered({
				expect: (sessionIdOf) => [
					{
						ref: "delegate-1",
						kind: "delegate",
						name: "slice owner",
						session: sessionIdOf("t1"),
						outcome: {
							status: "done",
							text: "built",
							cut: false,
							answer: `${sessionRoot}/delegates/${sessionIdOf("t1")}.answer.md`,
						},
					},
					{
						ref: "delegate-2",
						kind: "delegate",
						name: "slice owner",
						session: sessionIdOf("t1"),
						outcome: { status: "failed", reason: "oom", detail: "signal 9 with no exit code" },
					},
				],
			}),
		],
	},
	{
		name: "a continued antigravity leaf starts again under its child session, with the same agy agent, staged brief and agy log, so agy loads its conversation",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "scout", onAntigravity: true }),
			Answer({ terminal: "t1", text: "ok", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: ok" }),
			Start({ kind: "delegate", continues: "delegate-1", message: "Also check the docs." }),
			AgyLaunched({
				terminal: "t2",
				expect: (sessionIdOf) => ({
					PI_OWNED_WORK_BRIEF: `${sessionRoot}/delegates/${sessionIdOf("t1")}.delegate-2.brief.json`,
					PI_OWNED_WORK_AGY_AGENT: "pi-leaf",
					PI_OWNED_WORK_AGY_LOG: `${sessionRoot}/delegates/${sessionIdOf("t1")}.agy.log`,
				}),
			}),
			End({ terminal: "t2", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
		],
	},
	{
		name: "a settled leaf whose staged brief on disk still says allowPublish continues with a brief that has no publish grant, and no PI_OWNED_WORK_PUBLISH",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "committer" }),
			Answer({ terminal: "t1", text: "committed", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: committed" }),
			stagesLegacyBrief("t1"),
			Start({ kind: "delegate", continues: "delegate-1", message: "Push it too." }),
			Launched({
				terminal: "t2",
				expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Push it too." }),
			}),
			publishEnvOf("t2"),
			End({ terminal: "t2", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
		],
	},
	{
		name: "a settled leaf that a reload carries with a brief that still says allowPublish continues with a staged brief that has no publish grant, as a leaf with no PI_OWNED_WORK_PUBLISH",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "committer" }),
			Answer({ terminal: "t1", text: "committed", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: committed" }),
			carriedWithLegacyGrants,
			Start({ kind: "delegate", continues: "delegate-1", message: "Push it too." }),
			Launched({
				terminal: "t2",
				expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Push it too." }),
			}),
			publishEnvOf("t2"),
			End({ terminal: "t2", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
		],
	},
	{
		name: "continuing a live delegate, a ref this agent never started, or work that is not a delegate is refused with the reason, before anything spawns",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "slice owner" }),
			Start({ kind: "watch" }),
			Start({
				kind: "delegate",
				continues: "delegate-1",
				refused: "delegate-1 still runs; continue it once it settles",
			}),
			Start({ kind: "delegate", continues: "delegate-9", refused: "no work is called delegate-9" }),
			Start({ kind: "delegate", continues: "watch-2", refused: "watch-2 is a watch, not a delegate" }),
			SpawnLevels({ expect: ["delegate-1 at level 2", "watch-2 at level 3"] }),
			Answer({ terminal: "t1", text: "built", end: exit(0) }),
			End({ terminal: "t2", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: built; watch-2 fired 0 (log watch.log): tail" }),
		],
	},
];

test.each(rows)("$name", (row) => Effect.runPromise(runRow(row)));

const outcomeOf = (call: Static<DelegateParams>) =>
	Effect.map(
		Effect.promise(() => delegate.execute("call", call, undefined, undefined, callerOf())),
		({ isError, details }) => ({
			isError,
			details,
			continued: Arr.map(continued.splice(0), ({ ref, message, group }) => ({
				ref: String(ref),
				message: Option.getOrUndefined(message),
				group: Option.getOrUndefined(group),
			})),
			started: Arr.map(started.splice(0), ({ brief: { model, message } }) => ({
				model: `${model.provider}/${model.id}`,
				message,
			})),
		}),
	);

test("a continuation hands the ledger its ref, message and group, and starts the settled delegate it gets back", () =>
	runtime.runPromise(
		Effect.map(
			outcomeOf({ continues: "delegate-1", message: "Also update the docs.", group: "review" }),
			(outcome) => {
				expect(outcome).toEqual({
					isError: false,
					details: {
						ref: "delegate-1",
						kind: "delegate",
						next: "call wait, or end your turn and delegate-1 wakes you",
					},
					continued: [{ ref: "delegate-1", message: "Also update the docs.", group: "review" }],
					started: [{ model: "openai/gpt-6-luna", message: "Also update the docs." }],
				});
			},
		),
	));

const refusedWith = (message: string) => ({
	isError: true,
	details: { error: "BadDelegate", message },
	continued: [],
	started: [],
});

const nameless = outcomeOf({ message: "m", role: "leaf", model: "quick", goal: "g" });

const messageless = outcomeOf({ name: "m", role: "leaf", model: "quick", goal: "g" });

test("a fresh call with no name or no message is a tool error that names the field, and starts nothing", () =>
	runtime.runPromise(
		Effect.map(Effect.all([nameless, messageless]), (outcomes) => {
			expect(outcomes).toEqual([
				refusedWith("name a `name`, which only a call with `continues` leaves out"),
				refusedWith("name a `message`, which only a call with `continues` leaves out"),
			]);
		}),
	));

test("a continuation that names a field of the brief it keeps is a tool error that names each, and continues nothing", () =>
	runtime.runPromise(
		Effect.map(
			outcomeOf({
				continues: "delegate-1",
				name: "renamed",
				goal: "Other goal.",
				model: "deep",
				reviews: "7",
			}),
			(outcome) => {
				expect(outcome).toEqual(
					refusedWith(
						"a continuation keeps the brief it started with: leave out `name`, `goal`, `model`, `reviews`",
					),
				);
			},
		),
	));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet())));
