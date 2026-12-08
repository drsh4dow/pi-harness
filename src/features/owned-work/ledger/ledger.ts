import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberMap from "effect/FiberMap";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { PiCli, PiSessions } from "#src/client/pi/index.ts";
import { Hc, type HcError, type RunSpec, Slices, terminalNameOf } from "#src/client/terminals/index.ts";
import { atLevel, launch, levels, publishEnv, readReply, type Self } from "#src/features/owned-work/child.ts";
import { Command, Draft, type LedgerState, type Step, type Verdict } from "#src/features/owned-work/step.ts";
import {
	type ContinueRequest,
	type DelegateStart,
	type GroupRequest,
	type Handle,
	type LedgerError,
	type LiveWork,
	MonotonicNanos,
	type NameTaken,
	type NotContinuable,
	monotonicNow,
	type Settled,
	StartRequest,
	type TimedRequest,
	type WorkEntry,
	type WorkRef,
} from "#src/features/owned-work/work.ts";
import { recordVerdict, type VerdictRecord, verdictsFolder } from "#src/features/pr/index.ts";
import { continuationOf } from "./continuation/index.ts";
import { type CommandRequest, framedArgv, serveReady, startTimeNow, watchTail } from "./frame/index.ts";
import { liveDelegates } from "./lifetime/index.ts";
import { Transitions } from "./transitions.ts";
import { type Peeked, type Wait, Waiting } from "./waiting/index.ts";

type SpawnError = HcError | PlatformError.PlatformError;

export type StartError = SpawnError | NameTaken;

export type LedgerFailure = LedgerError | StartError | NotContinuable;

type DiskServices = Effect.Services<ReturnType<ReturnType<typeof recordVerdict>>>;

export class Host extends Context.Service<
	Host,
	{
		readonly wake: (results: ReadonlyArray<Settled>) => Effect.Effect<void>;
		readonly append: (entry: WorkEntry) => Effect.Effect<void>;
	}
>()("pi-harness/features/owned-work/ledger/ledger/Host") {}

export class Ledger extends Context.Service<
	Ledger,
	{
		readonly start: (request: StartRequest) => Effect.Effect<Handle, StartError>;
		readonly continuation: (request: ContinueRequest) => Effect.Effect<DelegateStart, LedgerError | NotContinuable>;
		readonly group: (request: GroupRequest) => Effect.Effect<Handle, LedgerError>;
		readonly cancel: (refs: ReadonlyArray<WorkRef>) => Effect.Effect<ReadonlyArray<Settled>, LedgerError>;
		readonly runStarted: Effect.Effect<void>;
		readonly turnEnded: Effect.Effect<Verdict>;
		readonly wait: Wait;
		readonly peek: Wait<Peeked>;
		readonly wentIdle: Effect.Effect<void>;
		readonly running: Effect.Effect<ReadonlyArray<WorkRef>>;
		readonly live: Effect.Effect<ReadonlyArray<LiveWork>>;
		readonly freeze: Effect.Effect<LedgerState>;
	}
>()("pi-harness/features/owned-work/ledger/ledger") {}

export interface LedgerOptions {
	readonly self: Self;
	readonly passEnv: Readonly<Record<string, string>>;
	readonly allowPublish: boolean;
	readonly firstRef: number;
	readonly handover: Option.Option<LedgerState>;
}

interface Kit {
	readonly options: LedgerOptions;
	readonly hc: (typeof Hc)["Service"];
	readonly host: (typeof Host)["Service"];
	readonly slices: (typeof Slices)["Service"];
	readonly sessions: (typeof PiSessions)["Service"];
	readonly cli: (typeof PiCli)["Service"];
	readonly disk: Context.Context<DiskServices>;
	readonly state: SubscriptionRef.SubscriptionRef<LedgerState>;
	readonly lock: Semaphore.Semaphore;
	readonly fibers: FiberSet.FiberSet;
	readonly deadlines: FiberMap.FiberMap<WorkRef>;
}

const commandChild = atLevel({ level: levels, role: "leaf" });

export const workLabel = {
	kind: "ow.kind",
	group: "ow.group",
	groupName: "ow.group.name",
} as const;

export const commandSpec =
	(options: Pick<LedgerOptions, "passEnv" | "allowPublish">) =>
	(ref: WorkRef, request: CommandRequest): Omit<RunSpec, "labels"> => ({
		ref,
		name: terminalNameOf(request.name),
		argv: ["choom", "-n", commandChild.oomScoreAdj, "--", "sh", ...framedArgv({ ref, request })],
		cwd: request.cwd,
		env: { ...options.passEnv, ...commandChild.env, ...publishEnv(options.allowPublish) },
	});

const specOf = (
	{ options, cli, disk }: Kit,
	ref: WorkRef,
	request: TimedRequest,
): Effect.Effect<RunSpec, SpawnError> => {
	const labels = { [workLabel.kind]: Draft.kindOf(request) };

	return Match.valueTags(request, {
		Delegate: ({ brief, childSession }) =>
			launch(cli)({ brief, level: options.self.level + 1, childSession, passEnv: options.passEnv }).pipe(
				Effect.map((spawn) => ({ ref, cwd: childSession.cwd, labels, ...spawn })),
				Effect.provideContext(disk),
			),
		Serve: (serve) => Effect.succeed({ ...commandSpec(options)(ref, serve), labels }),
		Watch: (watch) => Effect.succeed({ ...commandSpec(options)(ref, watch), labels }),
	});
};

const recordOf = (kit: Kit, record: VerdictRecord) =>
	recordVerdict(verdictsFolder(kit.options.passEnv["HOME"] ?? ""))(record).pipe(
		Effect.provideContext(kit.disk),
		Effect.catchCause((cause) => Effect.logWarning(`no verdict record at ${record.head}`, cause)),
	);

const apply = <Reply>(kit: Kit, transition: (current: LedgerState) => Step<Reply>): Effect.Effect<Reply> =>
	attempt(kit, (current) => Result.succeed(transition(current)));

const run = (kit: Kit, command: Command): Effect.Effect<unknown> =>
	Match.valueTags(command, {
		Append: ({ entry }) => kit.host.append(entry),
		Kill: ({ terminal }) => kit.hc.kill(terminal),
		ShowInGroup: ({ terminal, group, name }) =>
			kit.hc.label(terminal, { [workLabel.group]: group, [workLabel.groupName]: name }),
		StopSlice: ({ ref }) => kit.slices.stop(ref),
		ReadAnswer: ({ ref, session, model, end }) =>
			Effect.flatMap(readReply(kit.sessions)({ session, model }), (answer) =>
				apply(kit, (current) => Transitions.answered(current, { ref, end, reply: answer })),
			),
		ReadTail: ({ watch, terminal, end }) =>
			watchTail({ hc: kit.hc, terminal, end, frame: { ref: watch.ref, shown: watch } }).pipe(
				Effect.orElseSucceed(() => ""),
				Effect.flatMap((tail) =>
					apply(kit, (current) => Transitions.watchEnded(current, { ref: watch.ref, end, tail })),
				),
			),
		ArmDeadline: ({ ref, after }) => {
			const passed = apply(kit, (current) => Transitions.deadlinePassed(current, ref));

			return FiberMap.run(kit.deadlines, ref, Effect.andThen(Effect.sleep(after), FiberSet.run(kit.fibers, passed)));
		},
		Disarm: ({ ref }) => FiberMap.remove(kit.deadlines, ref),
		Wake: ({ results }) => kit.host.wake(results),
		Unstage: ({ session }) => kit.cli.unstage(session),
		RecordVerdict: ({ record }) => recordOf(kit, record),
	});

const runOutsideLock = (kit: Kit, command: Command): Effect.Effect<void> =>
	Effect.asVoid(FiberSet.run(kit.fibers, run(kit, command)));

const attempt = <Reply, Failure>(
	kit: Kit,
	transition: (current: LedgerState) => Result.Result<Step<Reply>, Failure>,
): Effect.Effect<Reply, Failure> =>
	Semaphore.withPermit(
		kit.lock,
		Effect.gen(function* () {
			const now = yield* monotonicNow;
			const current = yield* SubscriptionRef.get(kit.state);
			const step = yield* Effect.fromResult(transition({ ...current, now }));

			yield* SubscriptionRef.set(kit.state, step.state);
			yield* Effect.forEach(step.commands, (command) =>
				Command.$is("Append")(command) ||
				Command.$is("ArmDeadline")(command) ||
				Command.$is("RecordVerdict")(command)
					? run(kit, command)
					: runOutsideLock(kit, command),
			);

			return step.reply;
		}),
	);

const awaitReady = (kit: Kit, handle: Handle, request: TimedRequest): Effect.Effect<Handle> => {
	if (!StartRequest.$is("Serve")(request)) {
		return Effect.succeed(handle);
	}

	const frame = { ref: handle.ref, shown: request };

	return Option.match(Option.all({ text: request.ready, terminal: handle.terminal }), {
		onNone: () => Effect.succeed(handle),
		onSome: ({ text, terminal }) =>
			serveReady({ hc: kit.hc, terminal, frame, text }).pipe(
				Effect.orElseSucceed(() => false),
				Effect.map((matched) => ({ ...handle, ready: Option.some(matched) })),
			),
	});
};

const spawn = (kit: Kit, ref: WorkRef, request: TimedRequest): Effect.Effect<Handle, SpawnError> =>
	Effect.flatMap(specOf(kit, ref, request), (spec) => kit.hc.run(kit.slices.wrap(spec))).pipe(
		Effect.matchEffect({
			onFailure: (error) =>
				Effect.flatMap(
					apply(kit, (current) => Transitions.spawnFailed(current, ref, error.message)),
					Option.match({ onNone: () => Effect.fail(error), onSome: Effect.succeed }),
				),
			onSuccess: (terminal) =>
				Effect.flatMap(
					apply(kit, (current) => Transitions.spawned(current, ref, terminal)),
					(handle) => awaitReady(kit, handle, request),
				),
		}),
	);

const start = (kit: Kit, asked: StartRequest): Effect.Effect<Handle, StartError> =>
	Effect.gen(function* () {
		const startTime = yield* startTimeNow;
		const request = { ...asked, startTime };
		const ref = yield* attempt(kit, (current) => Transitions.start(current, request));
		const detachedSpawn = yield* FiberSet.run(kit.fibers, spawn(kit, ref, request));

		return yield* Fiber.join(detachedSpawn);
	});

const follow = (kit: Kit): Effect.Effect<void> =>
	Stream.runForEach(kit.hc.notices, (notice) =>
		Match.valueTags(notice, {
			Ended: ({ terminal, end }) => apply(kit, (current) => Transitions.ended(current, terminal, end)),
			Resynced: ({ terminals, subscribedAt }) =>
				apply(kit, (current) => Transitions.resynced(current, terminals, MonotonicNanos(subscribedAt))),
		}),
	);

export const ledgerLayer = (
	options: LedgerOptions,
): Layer.Layer<Ledger, never, Hc | Host | Slices | PiSessions | PiCli | DiskServices> =>
	Layer.effect(
		Ledger,
		Effect.gen(function* () {
			const now = yield* monotonicNow;

			const kit: Kit = {
				options,
				hc: yield* Hc,
				host: yield* Host,
				slices: yield* Slices,
				sessions: yield* PiSessions,
				cli: yield* PiCli,
				disk: yield* Effect.context<DiskServices>(),
				state: yield* SubscriptionRef.make(
					Option.getOrElse(options.handover, () => Transitions.initial(options.self.role, options.firstRef, now)),
				),
				lock: yield* Semaphore.make(1),
				fibers: yield* FiberSet.make(),
				deadlines: yield* FiberMap.make<WorkRef>(),
			};

			yield* Effect.forEach(Option.toArray(options.handover), (state) =>
				Effect.all([kit.hc.follow, kit.cli.adopt(liveDelegates(state)), apply(kit, Transitions.carried)]),
			);
			yield* Effect.forkScoped(follow(kit));

			return {
				start: (request) => start(kit, request),
				continuation: (request) =>
					Effect.flatMap(SubscriptionRef.get(kit.state), (state) =>
						Effect.fromResult(continuationOf(state)(request)),
					),
				group: (request) => attempt(kit, (current) => Transitions.group(current, request)),
				cancel: (refs) => attempt(kit, (current) => Transitions.cancel(current, refs)),
				runStarted: Effect.asVoid(apply(kit, Transitions.runStarted)),
				turnEnded: apply(kit, Transitions.turnEnded),
				wait: Waiting.waitOn(kit.state, (scope) => apply(kit, (current) => Waiting.take(current, scope))),
				peek: Waiting.waitOn(kit.state, (scope) =>
					Effect.map(SubscriptionRef.get(kit.state), (current) => Waiting.peek(current, scope)),
				),
				wentIdle: Effect.asVoid(apply(kit, Transitions.wentIdle)),
				running: Effect.map(SubscriptionRef.get(kit.state), Transitions.running),
				live: Effect.map(SubscriptionRef.get(kit.state), Transitions.live),
				freeze: Effect.andThen(Semaphore.take(kit.lock, 1), SubscriptionRef.get(kit.state)),
			};
		}),
	);
