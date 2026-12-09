import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import type * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Rec from "effect/Record";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import {
	Hc,
	HcError,
	HcNotice,
	type RunSpec,
	Slices,
	TerminalAddress,
	TerminalEnd,
} from "#src/client/terminals/index.ts";
import type { ChildSession } from "#src/features/owned-work/work.ts";

export type HeldSpawn = "succeeds" | "fails";

export interface HcWorld {
	readonly notices: Queue.Queue<HcNotice>;
	readonly listening: Latch.Latch;
	readonly spawns: Array<HeldSpawn>;
	readonly gate: Semaphore.Semaphore;
	readonly sessions: Map<string, ChildSession>;
	readonly specs: Map<string, RunSpec>;
	readonly kills: Array<string>;
	readonly gone: Set<string>;
	readonly slices: Set<string>;
	readonly spawnLevels: Array<string>;
	readonly shown: Array<string>;
}

const hangUp = (terminal: TerminalAddress) =>
	HcNotice.Ended({ terminal, end: TerminalEnd.Exited({ code: Option.none(), signal: Option.some(1) }) });

export const printed = "tail";

const linuxMaxArgStrlen = 128 * 1024;

const tooLong = (spec: RunSpec) => Arr.some(spec.argv, (word) => Buffer.byteLength(word) >= linuxMaxArgStrlen);

const failed = (why: string) => HcError.make({ method: "terminal.run", kind: "spawn_failed", message: why });

const shownAs = (what: string, labels: Readonly<Record<string, string>>) => {
	const pairs = Arr.map(Rec.toEntries(labels), Arr.join("="));

	return `${what} (${Arr.join(pairs, ", ")})`;
};

const argOf = (argv: ReadonlyArray<string>, flag: string) =>
	Option.flatMap(
		Arr.findFirstIndex(argv, (word) => word === flag),
		(at) => Arr.get(argv, at + 1),
	);

const recordSpawn = (world: HcWorld, spec: RunSpec, terminal: TerminalAddress) => {
	const session = Option.all({ id: argOf(spec.argv, "--session-id"), dir: argOf(spec.argv, "--session-dir") });

	world.specs.set(terminal, spec);
	world.slices.add(spec.ref);
	world.spawnLevels.push(`${spec.ref} at level ${spec.env["PI_OWNED_WORK_LEVEL"] ?? "none"}`);
	world.shown.push(shownAs(spec.name, spec.labels));

	for (const { id, dir } of Option.toArray(session)) {
		world.sessions.set(terminal, { id, dir, cwd: spec.cwd });
	}

	return terminal;
};

export const hcOf = (world: HcWorld) => {
	const spawned = { count: 0 };

	const recorded = (terminal: TerminalAddress) => () => {
		world.kills.push(terminal);
		world.gone.add(terminal);
	};

	const kill = (terminal: TerminalAddress) =>
		Effect.andThen(Effect.sync(recorded(terminal)), Queue.offer(world.notices, hangUp(terminal)));

	const run = Effect.fn("run")(function* (spec: RunSpec) {
		const held = world.spawns.shift();

		yield* world.listening.open;

		if (held !== undefined) {
			yield* Semaphore.take(world.gate, 1);
		}

		if (tooLong(spec)) {
			return yield* failed("E2BIG");
		}

		if (held === "fails") {
			return yield* failed("no such program");
		}

		return recordSpawn(world, spec, TerminalAddress(`t${String((spawned.count += 1))}`));
	});

	const queued = Stream.fromQueue(world.notices);

	return Layer.succeed(Hc, {
		run,
		open: () => Effect.fail(failed("no window in a test")),
		labelsOf: () => Effect.succeed({}),
		kill,
		label: (terminal, labels) =>
			Effect.sync(() => {
				world.shown.push(shownAs(terminal, labels));
			}),
		waitForOutput: () => Effect.succeed(true),
		read: () => Effect.succeed(printed),
		follow: world.listening.open,
		notices: Stream.unwrap(Effect.as(world.listening.await, queued)),
	});
};

export const slicesOf = (world: HcWorld) =>
	Layer.succeed(Slices, {
		wrap: (spec) => spec,
		stop: (ref) =>
			Effect.sync(() => {
				world.slices.delete(ref);
			}),
		stopAll: Effect.sync(() => {
			world.slices.clear();
		}),
	});
