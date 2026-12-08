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
import * as Str from "effect/String";

import {
	type ControlSocketError,
	controlSocketOf,
	ownProcess,
	type PiCli,
	piCliLayer,
	type PiHost,
	piHost,
	type PiSessions,
	piSessionsLayer,
	unwrapMessage,
} from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import {
	type Hc,
	hcLayer,
	type HerdrApp,
	herdrAppLayer,
	type Slices,
	slicesLayer,
	TerminalAddress,
} from "#src/client/terminals/index.ts";
import { inheritedEnv, Self, selfFromEnv, withAgentBin } from "#src/features/owned-work/child.ts";
import { Ledger, ledgerLayer } from "#src/features/owned-work/ledger/index.ts";
import { firstRefAfter } from "#src/features/owned-work/recorded.ts";
import type { Settled } from "#src/features/owned-work/work.ts";
import { publishAllowed } from "#src/features/publish-gate/index.ts";
import { Bridge, type BridgeContext } from "./bridge.ts";
import { forkInTab, restoreDraft } from "./fork.ts";
import * as Handover from "./handover.ts";
import { hostLayer, messageOf, type Relay } from "./host.ts";
import { Tools, type ToolServices } from "./tools.ts";

type RuntimeServices = Ledger | ToolServices | Hc | Slices | PiCli | PiSessions | HerdrApp | NodeServices.NodeServices;

interface Session {
	readonly host: PiHost<RuntimeServices, never>;
	readonly lineage: Handover.Lineage;
	readonly relay: Relay;
	readonly ownTerminal: Option.Option<TerminalAddress>;
	readonly passEnv: Readonly<Record<string, string>>;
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
	const ledger = ledgerLayer({ self, passEnv, allowPublish: publishAllowed(env), firstRef, handover });

	const slices = Self.$is("Root")(self)
		? slicesLayer({ slice: sliceOf(agentKey), rootPid: Option.some(process.pid) })
		: slicesLayer({ slice: self.slice, rootPid: Option.none() });

	const services = servicesOf(pi, { agentKey, parent, relay, slices, childExtensions });
	const host = piHost(Layer.provideMerge(ledger, services));

	return { host, lineage: { agentKey, stamp }, relay, ownTerminal: parent, passEnv };
};

export const delegatesDirOf = ({ sessionDir, tmpDir }: { readonly sessionDir: string; readonly tmpDir: string }) =>
	sessionDir === "" ? `${tmpDir}/pi-delegates-${uuidv7()}` : `${sessionDir}/delegates`;

const placeOf = (self: Self, ctx: StartContext, env: Env) => {
	const sessionDir = ctx.sessionManager.getSessionDir();
	const tmpDir = Option.getOrElse(Option.filter(Option.fromUndefinedOr(env["TMPDIR"]), Str.isNonEmpty), () => "/tmp");

	return { dir: Self.$is("Root")(self) ? delegatesDirOf({ sessionDir, tmpDir }) : sessionDir };
};

interface Start {
	readonly ctx: StartContext;
	readonly env: Env;
	readonly childExtensions: ReadonlyArray<string>;
	readonly inheritance: Handover.Inheritance;
	readonly stamp: number;
	readonly sliceOf: (agentKey: string) => string;
	readonly socket: string;
}

const sessionOf = (pi: SessionPi, start: Start) =>
	Effect.flatMap(selfFromEnv(start.env), (self) => {
		const { ctx, env, socket } = start;
		const session: Session = runtimeOf(pi, start, self);
		const tools = Tools.register(pi, session.host, self, placeOf(self, ctx, env), ctx.sessionManager);

		const unbridged = ({ path, why }: ControlSocketError) =>
			Effect.sync(() => {
				ctx.ui.notify(`ow cannot reach this session, its control socket ${path} did not open: ${why}`, "warning");
			});

		const bridged = Self.$is("Root")(self)
			? Effect.catchTag(
					Bridge.opened({ host: session.host, path: socket, ctx, tools }),
					"ControlSocketError",
					unbridged,
				)
			: Effect.void;

		return Effect.as(bridged, session);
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
	readonly pi: SessionPi;
	readonly env: Env;
	readonly childExtensions: ReadonlyArray<string>;
	readonly current: Current;
	readonly socket: string;
}

const begin =
	({ pi, env, childExtensions, current, socket }: Load) =>
	(event: SessionStartEvent, ctx: StartContext) =>
		Effect.gen(function* () {
			const stamp = yield* Handover.ledgerStamp;
			const sliceOf = yield* Handover.rootSlices;
			const lineage = { stamp, agentKey: Handover.newAgentKey() };
			const inheritance = Handover.inheritanceOf(lineage)(event.reason, Handover.take());
			const session = yield* sessionOf(pi, { ctx, env, childExtensions, inheritance, stamp, sliceOf, socket });

			current.session = Option.some(session);
			restoreDraft({ event, ctx, env });
			yield* awaitOn(session.host)(Handover.stopStale({ ui: ctx.ui, sliceOf })(inheritance));
		});

export const end = (current: Current) => (event: SessionShutdownEvent) => {
	const ending = current.session;

	current.session = Option.none();

	return Option.match(ending, {
		onNone: () => Effect.void,
		onSome: (session) =>
			Effect.andThen(
				awaitOn(session.host)(Handover.leave(session.lineage)(event)),
				Effect.promise(() => session.host.dispose()),
			),
	});
};

export const ownedWork =
	(childExtensions: ReadonlyArray<string>) =>
	(agentDir: string, processEnv: Env, socket = controlSocketOf(processEnv, ownProcess())) =>
	(pi: SessionPi) => {
		const env = withAgentBin(agentDir)(processEnv);
		const host = piHost(Layer.provideMerge(sourceStampLayer, NodeServices.layer));
		const current: Current = { session: Option.none() };
		const load: Load = { pi, env, childExtensions, current, socket };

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
			sessionStart: (event: SessionStartEvent, ctx: StartContext): Promise<void> =>
				host.run(begin(load)(event, ctx)),
			input: ({ text }: InputEvent, ctx: ExtensionContext) => {
				const session = { dir: ctx.sessionManager.getSessionDir(), id: ctx.sessionManager.getSessionId() };

				return Option.match(unwrapMessage(session)(text), {
					onNone: () => ({ action: "continue" as const }),
					onSome: (message) => ({ action: "transform" as const, text: message }),
				});
			},
			agentStart: () => withLedger(() => (ledger) => ledger.runStarted),
			beforeSettle: (event: AgentBeforeSettleEvent, ctx: ExtensionContext) =>
				withLedger((session) => settle(session, event, ctx)),
			settled: () => withLedger(() => (ledger) => ledger.wentIdle),
			beforeSwitch: (_event: SessionBeforeSwitchEvent, ctx: ExtensionContext) => withLedger(() => cancelUnless(ctx)),
			beforeFork: (event: SessionBeforeForkEvent, ctx: ExtensionContext) =>
				withLedger((session) => forkOrAsk(session, event, ctx)),
			shutdown: (event: SessionShutdownEvent): Promise<void> => host.run(end(current)(event)),
		};
	};
