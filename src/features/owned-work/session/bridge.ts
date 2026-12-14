import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Static, TSchema } from "typebox";
import { Check, Errors } from "typebox/value";

import {
	ConfirmMergeReply,
	ConfirmMergeRequest,
	type ConfirmMergeTarget,
	ControlReply,
	ControlRequest,
	ControlSocketError,
	type ControlTool,
	listen,
} from "#src/client/control-socket/index.ts";
import type { PiHost } from "#src/client/pi/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { Ledger, Out, Waiting } from "#src/features/owned-work/ledger/index.ts";
import type { ModelCaller } from "#src/features/owned-work/models.ts";
import { WorkRef } from "#src/features/owned-work/work.ts";
import type { selectWork } from "#src/features/state-folder/index.ts";
import type { ConfirmMerge } from "./confirm-merge.ts";
import { WaitParams, waitTimeout } from "./params.ts";
import type { Registered } from "./tools.ts";

interface Reply {
	readonly isError: boolean;
	readonly details: JsonValue;
}

const refused = (error: string, message: string): Reply => ({ isError: true, details: { error, message } });

export type BridgeContext = ModelCaller & Pick<ExtensionContext, "hasPendingMessages">;

const callerIn = (ctx: BridgeContext, cwd: string): BridgeContext => ({
	cwd,
	model: ctx.model,
	modelRegistry: ctx.modelRegistry,
	hasPendingMessages: () => ctx.hasPendingMessages(),
});

interface Call {
	readonly params: unknown;
	readonly signal: AbortSignal;
	readonly ctx: BridgeContext;
}

type Route = (call: Call) => Effect.Effect<Reply, never, Ledger>;

const valid =
	<Params extends TSchema>(
		parameters: Params,
		run: (call: Call, params: Static<Params>) => ReturnType<Route>,
	): Route =>
	(call) => {
		if (Check(parameters, call.params)) {
			return run(call, call.params);
		}

		const problems = Arr.map(
			Errors(parameters, call.params),
			({ instancePath, message }) => `params${instancePath} ${message}`,
		);

		return Effect.succeed(refused("BadParams", Arr.join(problems, ", ")));
	};

const peeked = valid(WaitParams, ({ signal, ctx }, { of, timeout }) => {
	const scope = Option.map(
		Option.fromUndefinedOr(of),
		Arr.map(({ ref }) => WorkRef(ref)),
	);

	const stop = Waiting.stop({ after: Duration.seconds(timeout ?? waitTimeout.default), signal, ctx });

	return Ledger.pipe(
		Effect.flatMap((ledger) => ledger.peek(scope, stop)),
		Effect.match({
			onFailure: (error) => ({ isError: true, details: Out.error(error) }),
			onSuccess: (found) => ({ isError: false, details: Waiting.peekOut(found, ctx.hasPendingMessages()) }),
		}),
	);
});

const listed: Route = () =>
	Ledger.pipe(
		Effect.flatMap((ledger) => ledger.live),
		Effect.map((live) => ({ isError: false, details: { work: Arr.map(live, Out.live) } })),
	);

const noDelegates: Route = () => Effect.succeed(refused("NoDelegates", "this session starts no delegates"));

const callId = "ow";

const checkBin = `${import.meta.dirname}/../../../../agent/bin/check`;

type Env = Readonly<Record<string, string | undefined>>;

const routesTo = (
	{ watch, serve, group, cancel, delegate }: Registered,
	env: Env,
	selection: Bridged["selection"],
): Record<ControlTool, Route> => {
	const throughChecks = wrapChecks({ bin: checkBin, env });

	return {
		watch: valid(watch.parameters, ({ signal, ctx }, params) =>
			Effect.promise(() =>
				watch.execute(callId, { ...params, command: throughChecks(params.command) }, signal, undefined, ctx),
			),
		),
		serve: valid(serve.parameters, ({ signal, ctx }, params) =>
			Effect.promise(() => serve.execute(callId, params, signal, undefined, ctx)),
		),
		group: valid(group.parameters, ({ signal }, params) =>
			Effect.promise(() => group.execute(callId, params, signal)),
		),
		cancel: valid(cancel.parameters, ({ signal }, params) =>
			Effect.promise(() => cancel.execute(callId, params, signal)),
		),
		delegate: Option.match(delegate, {
			onNone: () => noDelegates,
			onSome: (tool) =>
				valid(tool.parameters, ({ signal, ctx }, params) =>
					Effect.promise(() => tool.execute(callId, params, signal, undefined, ctx)),
				),
		}),
		select_work: Option.match(selection, {
			onNone: () => () => Effect.succeed(refused("NotPrimary", "Only the primary selects work.")),
			onSome: (tool) =>
				valid(tool.parameters, ({ signal }, params) => Effect.promise(() => tool.execute(callId, params, signal))),
		}),
		wait: peeked,
		ls: listed,
	};
};

interface Bridged {
	readonly ctx: BridgeContext;
	readonly tools: Registered;
	readonly selection: Option.Option<ReturnType<typeof selectWork>>;
	readonly env: Env;
	readonly confirm: Option.Option<ConfirmMerge>;
}

const isDefect = <Failure>(cause: Cause.Cause<Failure>) => !Cause.hasInterruptsOnly(cause);

const confirmed = (confirm: Option.Option<ConfirmMerge>, target: ConfirmMergeTarget, peerGone: AbortSignal) =>
	Option.match(confirm, {
		onNone: () =>
			Effect.succeed<ConfirmMergeReply>({
				kind: "confirm-merge",
				decision: "denied",
				why: "this session is no primary root, and only a primary root's human confirms a merge",
			}),
		onSome: (ask) => ask(target, peerGone),
	}).pipe(
		Effect.catchCauseIf(isDefect, (cause) =>
			Effect.succeed<ConfirmMergeReply>({ kind: "confirm-merge", decision: "denied", why: Cause.pretty(cause) }),
		),
		Effect.flatMap((reply) => Effect.orDie(Schema.encodeEffect(ConfirmMergeReply)(reply))),
	);

const answer = ({ ctx, tools, env, confirm, selection }: Bridged) => {
	const routes = routesTo(tools, env, selection);

	const controlled = (line: string, signal: AbortSignal) =>
		Schema.decodeEffect(ControlRequest)(line).pipe(
			Effect.matchEffect({
				onFailure: ({ message }) => Effect.succeed(refused("BadRequest", message)),
				onSuccess: ({ tool, params, cwd }) => routes[tool]({ params, signal, ctx: callerIn(ctx, cwd) }),
			}),
			Effect.catchCauseIf(isDefect, (cause) => Effect.succeed(refused("Defect", Cause.pretty(cause)))),
			Effect.flatMap((reply) => Effect.orDie(Schema.encodeEffect(ControlReply)(reply))),
		);

	return (line: string, signal: AbortSignal) =>
		Schema.decodeEffect(ConfirmMergeRequest)(line).pipe(
			Effect.matchEffect({
				onFailure: () => controlled(line, signal),
				onSuccess: ({ target }) => confirmed(confirm, target, signal),
			}),
		);
};

interface Opening extends Bridged {
	readonly host: Pick<PiHost<Ledger | NodeServices.NodeServices, never>, "fork">;
	readonly path: string;
}

interface Opened {
	readonly close: Effect.Effect<void>;
}

const opened = ({ host, path, ...bridged }: Opening): Effect.Effect<Opened, ControlSocketError> =>
	Effect.gen(function* () {
		const bound = yield* Deferred.make<string, ControlSocketError>();
		const markBound = Deferred.succeed(bound, path);

		const fiber = host.fork(
			listen({ path, handle: answer(bridged) }).pipe(
				Effect.andThen(markBound),
				Effect.andThen(Effect.never),
				Effect.scoped,
			),
		);

		const stopWatching = fiber.addObserver((exit) => {
			Deferred.doneUnsafe(
				bound,
				Exit.isFailure(exit)
					? Exit.failCause(exit.cause)
					: Exit.fail(ControlSocketError.make({ path, why: "control socket stopped before binding" })),
			);
		});

		yield* bound.pipe(Deferred.await, Effect.ensuring(Effect.sync(stopWatching)));

		return { close: fiber.pipe(Fiber.interrupt, Effect.asVoid) };
	});

export const Bridge = { opened };
