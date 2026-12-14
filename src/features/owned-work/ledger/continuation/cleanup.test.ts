import { afterAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { Gh } from "#src/client/github/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Self } from "#src/features/owned-work/child.ts";
import { Ledger } from "#src/features/owned-work/ledger/index.ts";
import { Act, type Row, runRow } from "#src/features/owned-work/ledger/ledger.fixture.ts";
import type { HeldSpawn } from "#src/features/owned-work/ledger/outside.fixture.ts";
import { drained } from "#src/features/owned-work/ledger/settle.fixture.ts";
import { type World, killed, sessionRoot } from "#src/features/owned-work/ledger/world.fixture.ts";
import { Tools } from "#src/features/owned-work/session/index.ts";
import { WorkRef } from "#src/features/owned-work/work.ts";

const { Hook, Start, End, Cancel, Launched, Running, Killed, TurnEnds, Leftovers, Spawned, Pause, Drive } = Act;

const runs = Hook({ event: "run starts" });

const brief = '{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[],"instructions":"Review."}';

const holdRemovals = Drive({ run: (world) => world.removals.close });

const openRemovals = Drive({ run: (world) => world.removals.open });

const continuedAfterCancel = Drive({
	run: (world) =>
		Effect.gen(function* () {
			const first = WorkRef("delegate-1");
			const results = yield* world.ledger.cancel([first]);

			world.delivered.push(...results);

			const request = yield* world.ledger.continuation({
				ref: first,
				message: Option.some("Use blue."),
				group: Option.none(),
			});

			yield* world.ledger.start(request);
		}).pipe(Effect.orDie),
});

const reloadedWhileRemovalsWait = Drive({
	run: (world) =>
		Effect.gen(function* () {
			const reloading = yield* Effect.forkChild(world.reload(Function.identity));

			yield* drained(world.inFlight);
			yield* world.removals.open;
			yield* Fiber.join(reloading);
		}),
});

const toolsOf = (world: World) =>
	Effect.gen(function* () {
		const outside = yield* Effect.context();

		const host = piHost(
			Layer.mergeAll(
				Layer.succeedContext(outside),
				Layer.succeed(Ledger, world.ledger),
				Layer.provideMerge(briefSourcesLayer, NodeServices.layer),
				Layer.mock(Gh)({}),
				Layer.mock(ClaudeUsage)({}),
				Layer.mock(SourceStamp)({}),
			),
		);

		yield* Effect.promise(() => host.run(Effect.void));

		const root = Self.Root({ role: "root", level: 1 });
		const own = { dir: sessionRoot, id: "root", briefPath: undefined };

		return {
			host,
			tools: Tools.register({ registerTool: Function.constVoid }, host, root, { dir: sessionRoot }, own),
		};
	});

type Registered = Effect.Success<ReturnType<typeof toolsOf>>["tools"];

const cancelOfBoth = (tools: Registered) => {
	const escape = new AbortController();
	const of = [{ ref: "delegate-1" }, { ref: "delegate-2" }];

	return {
		reply: tools.cancel.execute("call", { of }, escape.signal),
		abort: () => {
			escape.abort();
		},
	};
};

const abortedCancelWhileRemovalsWait = Drive({
	run: (world) =>
		Effect.gen(function* () {
			const { host, tools } = yield* toolsOf(world);
			const { reply, abort } = cancelOfBoth(tools);

			yield* drained(world.inFlight);
			abort();

			const answered = yield* Effect.tryPromise({ try: () => reply, catch: () => "interrupted" }).pipe(
				Effect.match({
					onFailure: (failure) => failure,
					onSuccess: ({ isError }) => (isError ? "failed" : "answered"),
				}),
			);

			expect({ answered, kills: [...world.kills] }).toEqual({ answered: "answered", kills: ["t1", "t2"] });

			yield* Effect.promise(() => host.dispose());
		}),
});

const lateCancelled = (heldThen: HeldSpawn): Row => ({
	name: `a delegate cancelled before its launch writes its staged files, whose spawn then ${heldThen === "succeeds" ? "succeeds" : "fails"}, leaves none of them behind and leaves its continuation's alone`,
	role: "root",
	acts: [
		runs,
		Drive({ run: (world) => world.writes.close }),
		Start({ kind: "delegate", name: "painter", heldThen }),
		Cancel({ refs: ["delegate-1"], expect: "delegate-1 failed: cancelled by your cancel call" }),
		Drive({ run: (world) => world.writes.open }),
		Start({ kind: "delegate", continues: "delegate-1", message: "Use blue." }),
		Spawned({ expect: "delegate-1" }),
		Launched({
			terminal: "t1",
			expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Use blue." }),
		}),
		Leftovers({ expect: ["t1.delegate-2.brief.json", "t1.delegate-2.message"] }),
		End({ terminal: "t1", end: killed(9) }),
		TurnEnds({ expect: "continue: delegate-2 failed: oom" }),
		Leftovers({ expect: [] }),
	],
});

const rows: ReadonlyArray<Row> = [
	{
		name: "an unrelated watch's deadline fires on time while a settled delegate's staged files wait to be removed",
		role: "root",
		acts: [
			runs,
			Start({ kind: "watch", deadlineMs: 1000 }),
			Start({ kind: "delegate", name: "painter" }),
			holdRemovals,
			End({ terminal: "t2", end: killed(9) }),
			Running({ expect: ["watch-1"] }),
			Pause({ ms: 1000 }),
			Killed({ expect: ["t1"] }),
			TurnEnds({ expect: "continue: watch-1 failed: deadline (log watch.log); delegate-2 failed: oom" }),
			Leftovers({ expect: ["t2.delegate-2.brief.json", "t2.delegate-2.message"] }),
			openRemovals,
			Leftovers({ expect: [] }),
		],
	},
	{
		name: "a registered cancel of two delegates, aborted while their staged files wait to be removed, still kills both and leaves no staged files",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "one" }),
			Start({ kind: "delegate", name: "two" }),
			holdRemovals,
			abortedCancelWhileRemovalsWait,
			Leftovers({
				expect: [
					"t1.delegate-1.brief.json",
					"t1.delegate-1.message",
					"t2.delegate-2.brief.json",
					"t2.delegate-2.message",
				],
			}),
			openRemovals,
			Leftovers({ expect: [] }),
			Hook({ event: "parent dies" }),
			Leftovers({ expect: [] }),
		],
	},
	{
		name: "a reload while a settled delegate's staged files wait to be removed removes them, keeps its continuation's files, and removes those once the parent dies",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "painter" }),
			holdRemovals,
			continuedAfterCancel,
			reloadedWhileRemovalsWait,
			Launched({
				terminal: "t2",
				expect: (sessionIdOf) => ({ session: sessionIdOf("t1"), brief, message: "Use blue." }),
			}),
			Leftovers({ expect: ["t1.delegate-2.brief.json", "t1.delegate-2.message"] }),
			Hook({ event: "parent dies" }),
			Leftovers({ expect: [] }),
		],
	},
	lateCancelled("succeeds"),
	lateCancelled("fails"),
];

test.each(rows)("$name", (row) => Effect.runPromise(runRow(row)));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet())));
