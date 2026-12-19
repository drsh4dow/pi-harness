import { uuidv7 } from "@earendil-works/pi-ai";
import type {
	AgentBeforeSettleEvent,
	ExtensionAPI,
	ExtensionContext,
	InputEvent,
	SessionBeforeForkEvent,
	SessionBeforeSwitchEvent,
	SessionShutdownEvent,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { AgySession, agySessionInPi } from "#src/client/agy/index.ts";
import { type ControlSocketError, controlSocketOf, ownProcess } from "#src/client/control-socket/index.ts";
import {
	PI_OWNED_WORK_BRIEF,
	type PiCli,
	type PiHost,
	type PiSessions,
	checkSelection,
	piCliLayer,
	piHost,
	piSessionsLayer,
	readStagedBrief,
	unwrapMessage,
} from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import {
	type Hc,
	type HerdrApp,
	type Slices,
	TerminalAddress,
	hcLayer,
	herdrAppLayer,
	slicesLayer,
} from "#src/client/terminals/index.ts";
import { fastSession } from "#src/features/fast/index.ts";
import { Self, inheritedEnv, selfFromEnv, withAgentBin } from "#src/features/owned-work/child.ts";
import { Ledger, ledgerLayer } from "#src/features/owned-work/ledger/index.ts";
import { firstRefAfter } from "#src/features/owned-work/recorded.ts";
import type { Settled } from "#src/features/owned-work/work.ts";
import { publishAllowed } from "#src/features/publish/index.ts";
import { selectWork } from "#src/features/state-folder/index.ts";
import { Bridge, type BridgeContext } from "./bridge.ts";
import { forkInTab, restoreDraft } from "./fork.ts";
import * as Handover from "./handover.ts";
import { type Relay, hostLayer, messageOf } from "./host.ts";
import { type ToolServices, Tools } from "./tools.ts";

type RuntimeServices = Ledger | ToolServices | Hc | Slices | PiCli | PiSessions | HerdrApp | NodeServices.NodeServices;

interface Session {
	readonly host: PiHost<RuntimeServices, never>;
	readonly lineage: Handover.Lineage;
	readonly relay: Relay;
	readonly ownTerminal: Option.Option<TerminalAddress>;
	readonly passEnv: Readonly<Record<string, string>>;
	readonly closeBridge: Effect.Effect<void>;
}

type Env = Readonly<Record<string, string | undefined>>;

interface Parts {
	readonly agentKey: string;
	readonly parent: Option.Option<TerminalAddress>;
	readonly relay: Relay;
	readonly slices: ReturnType<typeof slicesLayer>;
}

type SessionPi = Pick<ExtensionAPI, "registerTool" | "sendMessage" | "appendEntry">;

type StartContext = BridgeContext &
	Pick<ExtensionContext, "hasUI"> & {
		readonly ui: Pick<ExtensionContext["ui"], "notify" | "setEditorText">;
		readonly sessionManager: Pick<
			ExtensionContext["sessionManager"],
			"getEntries" | "getSessionDir" | "getSessionId" | "getBranch"
		>;
	};

const servicesOf = (pi: SessionPi, parts: Pick<Start, "childExtensions"> & Parts) => {
	const cli = piCliLayer(parts.childExtensions);
	const hc = hcLayer({ agentKey: parts.agentKey, parent: parts.parent });
	const host = hostLayer({ pi, relay: parts.relay });
	const own = Layer.mergeAll(hc, host, parts.slices, piSessionsLayer, cli, herdrAppLayer);

	return Layer.provideMerge(own, Layer.provideMerge(Tools.layer, NodeServices.layer));
};

const runtimeOf = (pi: SessionPi, { ctx, env, childExtensions, inheritance, stamp, sliceOf }: Start, self: Self) => {
	const { agentKey } = inheritance;
	const parent = Option.map(Option.fromUndefinedOr(env["HC_TERMINAL_ID"]), TerminalAddress);
	const relay: Relay = { waiter: Option.none() };
	const firstRef = firstRefAfter(ctx.sessionManager.getEntries());
	const passEnv = inheritedEnv(env);
	const handover = Handover.stateOf(inheritance);
	const ledger = ledgerLayer({ self, passEnv, firstRef, handover });

	const slices = Self.$is("Root")(self)
		? slicesLayer({ slice: sliceOf(agentKey), rootPid: Option.some(process.pid) })
		: slicesLayer({ slice: self.slice, rootPid: Option.none() });

	const services = servicesOf(pi, { agentKey, parent, relay, slices, childExtensions });
	const host = ledger.pipe(Layer.provideMerge(services), piHost);

	return {
		host,
		lineage: { agentKey, stamp },
		relay,
		ownTerminal: parent,
		passEnv,
		closeBridge: Effect.void,
	};
};

export const delegatesDirOf = ({ sessionDir, tmpDir }: { readonly sessionDir: string; readonly tmpDir: string }) =>
	Effect.map(Path.Path, (path) =>
		sessionDir === "" ? path.resolve(tmpDir, `pi-delegates-${uuidv7()}`) : path.resolve(sessionDir, "delegates"),
	);

const directoryOf = (self: Self, ctx: StartContext, env: Env) => {
	const sessionDir = ctx.sessionManager.getSessionDir();

	const tmpDir = Option.fromUndefinedOr(env["TMPDIR"]).pipe(
		Option.filter(Str.isNonEmpty),
		Option.getOrElse(() => "/tmp"),
	);

	return Self.$is("Root")(self) ? delegatesDirOf({ sessionDir, tmpDir }) : Effect.succeed(sessionDir);
};

interface Start {
	readonly fast: ReturnType<typeof fastSession>;
	readonly ctx: StartContext;
	readonly env: Env;
	readonly childExtensions: ReadonlyArray<string>;
	readonly inheritance: Handover.Inheritance;
	readonly stamp: number;
	readonly sliceOf: (agentKey: string) => string;
}

const sessionOf = (pi: SessionPi, start: Start) =>
	Effect.gen(function* () {
		const self = yield* selfFromEnv(start.env);
		const { ctx, env } = start;

		const ownSession = {
			dir: ctx.sessionManager.getSessionDir(),
			id: ctx.sessionManager.getSessionId(),
			briefPath: env[PI_OWNED_WORK_BRIEF],
		};

		const brief = Self.$is("Delegate")(self) ? yield* readStagedBrief(ownSession) : undefined;
		const { fast } = start;

		const id = `${ownSession.id}:${start.inheritance.agentKey}`;

		if (Self.$is("Delegate")(self)) {
			fast.start(id, brief?.fast);
		}

		const session: Session = runtimeOf(pi, start, self);
		const dir = yield* directoryOf(self, ctx, env);
		const tools = Tools.register(pi, session.host, self, { dir, fast: fast.access }, brief?.readOnly ?? false);

		const selection = Self.$is("Root")(self)
			? Option.some(selectWork({ env, pi, session: ctx.sessionManager, host: session.host }))
			: Option.none();

		for (const tool of Option.toArray(selection)) {
			pi.registerTool(tool);
		}

		const runsOw = Self.$is("Root")(self) || Option.exists(agySessionInPi(env), AgySession.guards.Worker);

		if (!runsOw) {
			return session;
		}

		const unbridged = ({ path, why }: ControlSocketError) =>
			Effect.sync(() => {
				ctx.ui.notify(`ow cannot reach this session: its control socket ${path} did not open: ${why}`, "warning");

				return session;
			});

		const path = controlSocketOf({ env, owner: ownProcess() });

		return yield* Bridge.opened({
			host: session.host,
			path,
			ctx,
			tools,
			env,
			selection,
			checkFast: fast.check,
		}).pipe(
			Effect.map(({ close }): Session => {
				if (Self.$is("Root")(self)) {
					fast.start(id);
				}

				return { ...session, closeBridge: close };
			}),
			Effect.catchTag("ControlSocketError", unbridged),
		);
	});

export const exitsWhenPromptResolves = (mode: ExtensionContext["mode"]): boolean => mode === "print" || mode === "json";

const continued = (event: AgentBeforeSettleEvent, results: ReadonlyArray<Settled>) =>
	Effect.map(Effect.forEach(results, messageOf), (messages) => ({
		entries: [...event.entries, ...Arr.map(messages, (message) => ({ type: "custom_message" as const, ...message }))],
		continue: true,
	}));

const awaitResults = (ledger: (typeof Ledger)["Service"], relay: Relay) =>
	Effect.gen(function* () {
		const waiter = yield* Deferred.make<ReadonlyArray<Settled>>();

		relay.waiter = Option.some(waiter);
		yield* ledger.wentIdle;

		return yield* Deferred.await(waiter);
	});

const settle =
	(session: Session, event: AgentBeforeSettleEvent, ctx: ExtensionContext) => (ledger: (typeof Ledger)["Service"]) =>
		Effect.flatMap(ledger.turnEnded, (verdict) =>
			Match.valueTags(verdict, {
				Continue: ({ results }) => continued(event, results),
				Idle: ({ outstanding }) =>
					exitsWhenPromptResolves(ctx.mode) && Arr.isReadonlyArrayNonEmpty(outstanding)
						? Effect.flatMap(awaitResults(ledger, session.relay), (results) => continued(event, results))
						: Effect.void,
				Finish: () =>
					Effect.sync(() => {
						ctx.shutdown();
					}),
			}),
		);

interface Asker {
	readonly hasUI: boolean;
	readonly ui: Pick<ExtensionContext["ui"], "confirm">;
}

const mayStopRunning = (ledger: Pick<(typeof Ledger)["Service"], "running">, ctx: Asker) =>
	Effect.flatMap(ledger.running, (refs) =>
		Arr.isReadonlyArrayNonEmpty(refs) && ctx.hasUI
			? Effect.promise(() =>
					ctx.ui.confirm(
						"Stop running work?",
						`${Arr.join(refs, ", ")} still run. Leaving this session stops them.`,
					),
				)
			: Effect.succeed(true),
	);

export const cancelUnless = (ctx: Asker) => (ledger: Pick<(typeof Ledger)["Service"], "running">) =>
	Effect.map(mayStopRunning(ledger, ctx), (agreed) => (agreed ? {} : { cancel: true }));

const forkOrAsk =
	(session: Session, event: SessionBeforeForkEvent, ctx: ExtensionContext) => (ledger: (typeof Ledger)["Service"]) =>
		Effect.flatMap(forkInTab({ event, ctx, ownTerminal: session.ownTerminal, env: session.passEnv }), (opened) =>
			opened ? Effect.succeed({ cancel: true }) : cancelUnless(ctx)(ledger),
		);

export const awaitOn =
	<Services>(host: PiHost<Services, never>) =>
	<Reply>(hook: Effect.Effect<Reply, never, Services>): Effect.Effect<Reply | undefined> =>
		Effect.suspend(() => Fiber.await(host.fork(hook))).pipe(
			Effect.flatMap((exit) =>
				Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) ? Effect.undefined : exit,
			),
		);

export interface Current {
	session: Option.Option<Session>;
}

interface Load {
	readonly fast: Start["fast"];
	readonly pi: SessionPi;
	readonly env: Env;
	readonly childExtensions: ReadonlyArray<string>;
	readonly current: Current;
}

const begin =
	({ pi, env, childExtensions, current, fast }: Load) =>
	(event: SessionStartEvent, ctx: StartContext) =>
		Effect.gen(function* () {
			const stamp = yield* Handover.ledgerStamp;
			const sliceOf = yield* Handover.rootSlices;
			const lineage = { stamp, agentKey: Handover.newAgentKey() };
			const inheritance = Handover.inheritanceOf(lineage)(event.reason, Handover.take());
			const session = yield* sessionOf(pi, { ctx, env, childExtensions, inheritance, stamp, sliceOf, fast });

			current.session = Option.some(session);
			restoreDraft({ event, ctx, env });
			yield* awaitOn(session.host)(Handover.stopStale({ ui: ctx.ui, sliceOf })(inheritance));
		});

export const end = (current: Current) => (event: SessionShutdownEvent) => {
	const ending = current.session;

	current.session = Option.none();

	return Option.match(ending, {
		onNone: () => Effect.void,
		onSome: (session) => {
			const handOver = awaitOn(session.host)(Handover.leave(session.lineage)(event));

			return session.closeBridge.pipe(
				Effect.andThen(handOver),
				Effect.andThen(Effect.promise(() => session.host.dispose())),
			);
		},
	});
};

type InputContext = Pick<ExtensionContext, "shutdown" | "mode" | "model" | "thinkingLevel"> & {
	readonly ui: Pick<ExtensionContext["ui"], "notify">;
	readonly sessionManager: Pick<ExtensionContext["sessionManager"], "getSessionId" | "getSessionDir">;
};

const refusedInput = (ctx: InputContext, reason: string) => {
	if (exitsWhenPromptResolves(ctx.mode)) {
		process.stderr.write(`Worker launch refused: ${reason}\n`);
		process.exitCode = 1;
	} else {
		ctx.ui.notify(reason, "error");
	}

	ctx.shutdown();

	return { action: "handled" as const };
};

const hooksOf = (childExtensions: ReadonlyArray<string>) => (agentDir: string, processEnv: Env) => (pi: SessionPi) => {
	const env: Env = withAgentBin(agentDir)(processEnv);
	const host = sourceStampLayer.pipe(Layer.provideMerge(NodeServices.layer), piHost);
	const current: Current = { session: Option.none() };
	const rootSocket = publishAllowed(env) ? controlSocketOf({ env, owner: ownProcess() }) : undefined;
	const fast = fastSession({ host, rootSocket });
	const load: Load = { pi, env, childExtensions, current, fast };

	const withLedger = <Reply>(
		handle: (
			session: Session,
		) => (ledger: (typeof Ledger)["Service"]) => Effect.Effect<Reply, never, RuntimeServices>,
	) =>
		Option.match(current.session, {
			onNone: () => Promise.resolve(),
			onSome: (session) => {
				const hook = Effect.flatMap(Ledger, handle(session));

				return host.run(awaitOn(session.host)(hook));
			},
		});

	return {
		fast,
		sessionStart: (event: SessionStartEvent, ctx: StartContext): Promise<void> => host.run(begin(load)(event, ctx)),
		input: ({ text }: InputEvent, ctx: InputContext) => {
			if (publishAllowed(env)) {
				return { action: "continue" as const };
			}

			if (Option.isNone(current.session)) {
				return refusedInput(
					ctx,
					"No matching worker session. Start a worker with delegate, not a nested pi command.",
				);
			}

			const staging = {
				dir: ctx.sessionManager.getSessionDir(),
				id: ctx.sessionManager.getSessionId(),
				briefPath: env[PI_OWNED_WORK_BRIEF],
			};

			const message = unwrapMessage(staging)(text);

			if (Option.isNone(message)) {
				return { action: "continue" as const };
			}

			return host.run(
				checkSelection(staging, ctx).pipe(
					Effect.map((problem) =>
						Option.isSome(problem)
							? refusedInput(ctx, problem.value)
							: { action: "transform" as const, text: message.value },
					),
					Effect.catchCause((cause) => Effect.succeed(refusedInput(ctx, Cause.pretty(cause)))),
				),
			);
		},
		agentStart: () => withLedger(() => (ledger) => ledger.runStarted),
		beforeSettle: (event: AgentBeforeSettleEvent, ctx: ExtensionContext) =>
			withLedger((session) => settle(session, event, ctx)),
		settled: () => withLedger(() => (ledger) => ledger.wentIdle),
		beforeSwitch: (_event: SessionBeforeSwitchEvent, ctx: ExtensionContext) => withLedger(() => cancelUnless(ctx)),
		beforeFork: (event: SessionBeforeForkEvent, ctx: ExtensionContext) =>
			withLedger((session) => forkOrAsk(session, event, ctx)),
		shutdown: (event: SessionShutdownEvent): Promise<void> =>
			host.run(Effect.andThen(fast.reset, end(current)(event))),
	};
};

type Hooks = ReturnType<ReturnType<ReturnType<typeof hooksOf>>>;

interface OwnedWorkPi extends SessionPi, Pick<ExtensionAPI, "registerCommand"> {
	readonly on: {
		(event: "before_provider_request", handler: Hooks["fast"]["beforeRequest"]): void;
		(event: "session_start", handler: Hooks["sessionStart"]): void;
		(event: "input", handler: Hooks["input"]): void;
		(event: "agent_start", handler: Hooks["agentStart"]): void;
		(event: "agent_before_settle", handler: Hooks["beforeSettle"]): void;
		(event: "agent_settled", handler: Hooks["settled"]): void;
		(event: "session_before_switch", handler: Hooks["beforeSwitch"]): void;
		(event: "session_before_fork", handler: Hooks["beforeFork"]): void;
		(event: "session_shutdown", handler: Hooks["shutdown"]): void;
	};
}

export const ownedWorkWith =
	(childExtensions: ReadonlyArray<string>) => (agentDir: string, processEnv: Env) => (pi: OwnedWorkPi) => {
		const work = hooksOf(childExtensions)(agentDir, processEnv)(pi);

		if (publishAllowed(processEnv)) {
			pi.registerCommand("fast", {
				description:
					"Toggle priority for OpenAI GPT requests. May cost more. Use 2h, until 17:00 [zone], status or off.",
				handler: work.fast.command,
			});
		}

		pi.on("before_provider_request", work.fast.beforeRequest);
		pi.on("session_start", work.sessionStart);
		pi.on("input", work.input);
		pi.on("agent_start", work.agentStart);
		pi.on("agent_before_settle", work.beforeSettle);
		pi.on("agent_settled", work.settled);
		pi.on("session_before_switch", work.beforeSwitch);
		pi.on("session_before_fork", work.beforeFork);
		pi.on("session_shutdown", work.shutdown);
	};
