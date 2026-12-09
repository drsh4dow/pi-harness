import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { Static, TSchema } from "typebox";
import { Check, Errors } from "typebox/value";

import { ControlSocketError, type PiHost, listen } from "#src/client/pi/index.ts";
import type { Caller } from "#src/features/owned-work/brief/index.ts";
import { Ledger, Out, Waiting } from "#src/features/owned-work/ledger/index.ts";
import { WaitParams } from "./params.ts";
import { type Registered, Tools } from "./tools.ts";

export const ControlTool = Schema.Literals(["watch", "serve", "delegate", "group", "cancel", "wait", "ls"]);

export type ControlTool = typeof ControlTool.Type;

const Request = Schema.fromJsonString(
	Schema.Struct({ tool: ControlTool, params: Schema.Unknown, cwd: Schema.optionalKey(Schema.String) }),
);

interface Reply {
	readonly isError: boolean;
	readonly details: JsonValue;
}

const refused = (error: string, message: string): Reply => ({ isError: true, details: { error, message } });

export type BridgeContext = Caller & Pick<ExtensionContext, "hasPendingMessages">;

const callerIn = (ctx: BridgeContext, cwd: string | undefined): BridgeContext => ({
	cwd: cwd ?? ctx.cwd,
	model: ctx.model,
	modelRegistry: ctx.modelRegistry,
	sessionManager: ctx.sessionManager,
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

const peeked = valid(WaitParams, ({ signal, ctx }, params) => {
	const { scope, stop } = Tools.waitingFor(params, signal, ctx);

	return Effect.flatMap(Ledger, (ledger) => ledger.peek(scope, stop)).pipe(
		Effect.match({
			onFailure: (error) => ({ isError: true, details: Out.error(error) }),
			onSuccess: (found) => ({ isError: false, details: Waiting.peekOut(found, ctx.hasPendingMessages()) }),
		}),
	);
});

const listed: Route = () =>
	Effect.map(
		Effect.flatMap(Ledger, (ledger) => ledger.live),
		(live) => ({ isError: false, details: { work: Arr.map(live, Out.live) } }),
	);

const noDelegates: Route = () => Effect.succeed(refused("NoDelegates", "this session starts no delegates"));

const callId = "ow";

const routesTo = ({ watch, serve, group, cancel, delegate }: Registered): Record<ControlTool, Route> => ({
	watch: valid(watch.parameters, ({ signal, ctx }, params) =>
		Effect.promise(() => watch.execute(callId, params, signal, undefined, ctx)),
	),
	serve: valid(serve.parameters, ({ signal, ctx }, params) =>
		Effect.promise(() => serve.execute(callId, params, signal, undefined, ctx)),
	),
	group: valid(group.parameters, ({ signal }, params) => Effect.promise(() => group.execute(callId, params, signal))),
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
	wait: peeked,
	ls: listed,
});

interface Bridged {
	readonly ctx: BridgeContext;
	readonly tools: Registered;
}

const answer = ({ ctx, tools }: Bridged) => {
	const routes = routesTo(tools);

	return (line: string, signal: AbortSignal) =>
		Schema.decodeEffect(Request)(line).pipe(
			Effect.matchEffect({
				onFailure: ({ message }) => Effect.succeed(refused("BadRequest", message)),
				onSuccess: ({ tool, params, cwd }) => routes[tool]({ params, signal, ctx: callerIn(ctx, cwd) }),
			}),
			Effect.catchCauseIf(
				(cause) => !Cause.hasInterruptsOnly(cause),
				(cause) => Effect.succeed(refused("Defect", Cause.pretty(cause))),
			),
			Effect.flatMap(({ isError, details }) => Out.text({ isError, details })),
		);
};

interface Opening extends Bridged {
	readonly host: Pick<PiHost<Ledger | NodeServices.NodeServices, never>, "fork">;
	readonly path: string;
}

const opened = ({ host, path, ...bridged }: Opening) =>
	Effect.gen(function* () {
		const bound = yield* Deferred.make<string, ControlSocketError>();
		const markBound = Deferred.succeed(bound, path);

		const fiber = host.fork(
			listen({ path, handle: answer(bridged) }).pipe(
				Effect.andThen(markBound),
				Effect.andThen(Effect.never),
				Effect.scoped,
				Effect.onExit((exit) => Deferred.done(bound, exit)),
				Effect.ignore({ log: "Warn", message: `no owned-work control socket at ${path}` }),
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

		yield* Effect.ensuring(Deferred.await(bound), Effect.sync(stopWatching));
	});

export const Bridge = { opened };
