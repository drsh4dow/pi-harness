import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Rec from "effect/Record";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { PI_OWNED_WORK_BRIEF } from "#src/client/agy/index.ts";
import {
	Hc,
	HcError,
	HcNotice,
	type RunSpec,
	Slices,
	TerminalAddress,
	TerminalEnd,
} from "#src/client/terminals/index.ts";
import type { World } from "./world.fixture.ts";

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

const stagedBrief = /^(?<dir>.+)\/(?<id>[^/]+)\.brief\.json$/u;

const stagedBriefSession = (spec: RunSpec) =>
	Option.flatMap(Option.fromUndefinedOr(spec.env[PI_OWNED_WORK_BRIEF]), (file) =>
		Option.fromUndefinedOr(stagedBrief.exec(file)?.groups),
	).pipe(Option.map(({ dir = "", id = "" }) => ({ dir, id })));

const recordSpawn = (world: Omit<World, "ledger" | "fs" | "reload">, spec: RunSpec, terminal: TerminalAddress) => {
	const piSession = Option.all({ id: argOf(spec.argv, "--session-id"), dir: argOf(spec.argv, "--session-dir") });
	const session = Option.orElse(piSession, () => stagedBriefSession(spec));

	world.specs.set(terminal, spec);
	world.slices.add(spec.ref);
	world.spawnLevels.push(`${spec.ref} at level ${spec.env["PI_OWNED_WORK_LEVEL"] ?? "none"}`);
	world.shown.push(shownAs(spec.name, spec.labels));

	for (const { id, dir } of Option.toArray(session)) {
		world.sessions.set(terminal, { id, dir, cwd: spec.cwd });
	}

	return terminal;
};

export const hcOf = (world: Omit<World, "ledger" | "fs" | "reload">) => {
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

export const slicesOf = (world: Omit<World, "ledger" | "fs" | "reload">) =>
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
