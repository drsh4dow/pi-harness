import { type JsonValue, uuidv7 } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type { Static } from "typebox";

import { type BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { type PiHost, makeSessionFolder, toolResult } from "#src/client/pi/index.ts";
import { type ClaudeUsage, claudeUsageFetchLayer } from "#src/client/providers/index.ts";
import { type SourceStamp, sourceStampLayer } from "#src/client/source-stamp/index.ts";
import type { FastAccess } from "#src/features/fast/index.ts";
import { type DelegateParams, delegateParams, parseCall } from "#src/features/owned-work/brief/index.ts";
import { type Self, canDelegate } from "#src/features/owned-work/child.ts";
import {
	HandleOut,
	Ledger,
	Out,
	ResultsOut,
	type Waited,
	Waiting,
	freshCall,
	parseContinuation,
} from "#src/features/owned-work/ledger/index.ts";
import { type ModelCaller, modelKeyOf, modelOf } from "#src/features/owned-work/models.ts";
import {
	BadDelegate,
	type ChildSession,
	type LedgerFailure,
	StartRequest,
	WorkRef,
} from "#src/features/owned-work/work.ts";
import {
	GroupParams,
	type HandleRef,
	RefsParams,
	ServeParams,
	WaitParams,
	WatchParams,
	delegateGuidelines,
	promptGuidelines,
	waitTimeout,
} from "./params.ts";
import { stdoutRedirectOf } from "./redirect.ts";

const resultOf = (json: JsonValue, isError: boolean) =>
	Effect.map(Out.text(json), (text) => toolResult({ text, json, isError }));

type CallServices = ToolServices | NodeServices.NodeServices;

type Runtime = PiHost<Ledger | CallServices, never>;

type Call<Reply> = (
	ledger: (typeof Ledger)["Service"],
) => Effect.Effect<Reply, LedgerFailure | BadDelegate, CallServices>;

const runTool =
	(runtime: Runtime, signal: AbortSignal | undefined) =>
	<Reply>(call: Call<Reply>, render: (reply: Reply) => JsonValue) => {
		const tool = Ledger.pipe(
			Effect.flatMap(call),
			Effect.matchEffect({
				onFailure: (error) => resultOf(Out.error(error), true),
				onSuccess: (reply) => resultOf(render(reply), false),
			}),
		);

		return runtime.run(tool, { signal });
	};

const refsOf = (of: ReadonlyArray<Static<typeof HandleRef>>) => Arr.map(of, ({ ref }) => WorkRef(ref));

type Place = Pick<ChildSession, "dir">;

const fastInfo = (access: Effect.Success<FastAccess>, choice: boolean | undefined) => {
	if (access === undefined || access.mode.kind === "off") {
		return choice === false ? { fast: "off" } : {};
	}

	const { mode } = access;

	return { fast: mode.kind === "session" ? "session" : DateTime.formatIso(DateTime.makeUnsafe(mode.deadline)) };
};

const delegateTool = (runtime: Runtime, place: Place, access: FastAccess = Effect.undefined) =>
	({
		name: "delegate",
		label: "delegate",
		description:
			"Start or resume a worker in a separate session. Returns a handle immediately. The answer arrives when the worker finishes.",
		promptGuidelines: delegateGuidelines,
		parameters: delegateParams,
		outputSchema: HandleOut,
		execute: (_id, call, signal, _update, ctx: ModelCaller) =>
			runTool(runtime, signal)(
				(ledger) =>
					Effect.gen(function* () {
						if (call.continues !== undefined) {
							const request = yield* parseContinuation(call.continues, call);
							const continuation = yield* ledger.continuation(request);
							const { fast, ...brief } = continuation.brief;

							yield* modelOf(ctx, modelKeyOf(brief.model));

							const current = fast === undefined ? undefined : yield* access;

							const keep =
								current !== undefined && current.root.id === fast?.id && current.root.path === fast.path;

							const handle = yield* ledger.start(
								keep ? continuation : StartRequest.Delegate({ ...continuation, brief }),
							);

							return { handle, fast: keep ? current : undefined };
						}

						const fresh = yield* freshCall(call);
						const { brief, cwd } = yield* parseCall(ctx, fresh);
						const childSession = { ...place, cwd, id: uuidv7() };
						const group = Option.fromUndefinedOr(call.group);

						const fast = call.fast === false ? undefined : yield* access;

						if (call.fast === true && (fast === undefined || fast.mode.kind === "off")) {
							return yield* BadDelegate.make({
								why: "Fast mode requires the user's active /fast authorization.",
							});
						}

						const handle = yield* ledger.start(
							StartRequest.Delegate({
								brief: fast === undefined ? brief : { ...brief, fast: fast.root },
								childSession,
								group,
							}),
						);

						return { handle, fast };
					}),
				({ handle, fast }) => ({
					...Out.handle(handle),
					...fastInfo(fast, call.fast),
				}),
			),
	}) satisfies ToolDefinition<DelegateParams, JsonValue>;

const serveTool = (runtime: Runtime) =>
	({
		name: "serve",
		label: "serve",
		description:
			"Run a background service until cancelled or its group finishes. Unlike watch, it sends no result on exit.",
		promptGuidelines,
		parameters: ServeParams,
		outputSchema: HandleOut,
		execute: (_id, { name, command, ready }, signal, _update, { cwd }: Pick<ModelCaller, "cwd">) =>
			runTool(runtime, signal)(
				(ledger) => ledger.start(StartRequest.Serve({ name, command, cwd, ready: Option.fromUndefinedOr(ready) })),
				(handle) => Out.command({ handle, redirect: stdoutRedirectOf(command) }),
			),
	}) satisfies ToolDefinition<typeof ServeParams, JsonValue>;

const watchTool = (runtime: Runtime, place: Place) =>
	({
		name: "watch",
		label: "watch",
		description:
			"Run a command in the background. Returns a handle immediately. On exit, reports the exit code, last lines and log path.",
		parameters: WatchParams,
		outputSchema: HandleOut,
		execute: (_id, { name, command, deadline }, signal, _update, { cwd }: Pick<ModelCaller, "cwd">) => {
			const after = Option.map(Option.fromUndefinedOr(deadline), Duration.seconds);
			const log = `${place.dir}/${uuidv7()}.log`;
			const request = StartRequest.Watch({ name, command, cwd, deadline: after, log });

			return runTool(runtime, signal)(
				(ledger) => Effect.andThen(makeSessionFolder(place.dir), ledger.start(request)),
				(handle) => Out.command({ handle, redirect: stdoutRedirectOf(command) }),
			);
		},
	}) satisfies ToolDefinition<typeof WatchParams, JsonValue>;

const groupTool = (runtime: Runtime) =>
	({
		name: "group",
		label: "group",
		description: "Group jobs to receive their results together. Services in the group stop when the jobs finish.",
		executionMode: "sequential",
		parameters: GroupParams,
		outputSchema: HandleOut,
		execute: (_id, { name, of }, signal) =>
			runTool(runtime, signal)((ledger) => ledger.group({ name, members: refsOf(of) }), Out.handle),
	}) satisfies ToolDefinition<typeof GroupParams, JsonValue>;

const cancelTool = (runtime: Runtime) =>
	({
		name: "cancel",
		label: "cancel",
		description: "Cancel jobs or services, including all members of a group. Returns undelivered results.",
		parameters: RefsParams,
		outputSchema: ResultsOut,
		execute: (_id, { of }, signal) =>
			runTool(runtime, signal)(
				(ledger) => ledger.cancel(refsOf(of)),
				(results) => ({ results: Arr.map(results, Out.result) }),
			),
	}) satisfies ToolDefinition<typeof RefsParams, JsonValue>;

const waitTool = (runtime: Runtime) =>
	({
		name: "wait",
		label: "wait",
		description:
			"Wait for the next job result instead of receiving it after this turn. On timeout, returns the jobs still running.\n\nCodemode: Not available.",
		exposure: "model-only",
		executionMode: "sequential",
		parameters: WaitParams,
		execute: (_id, { of, timeout }, signal, _update, ctx: Pick<ExtensionContext, "hasPendingMessages">) => {
			const scope = Option.map(Option.fromUndefinedOr(of), refsOf);
			const stop = Waiting.stop({ after: Duration.seconds(timeout ?? waitTimeout.default), signal, ctx });

			const timedOut = ({ results, running }: Waited) =>
				Arr.isReadonlyArrayEmpty(results) &&
				Arr.isReadonlyArrayNonEmpty(running) &&
				!ctx.hasPendingMessages() &&
				signal?.aborted !== true;

			const tool = Effect.flatMap(Ledger, (ledger) =>
				Effect.tap(ledger.wait(scope, stop), (waited) => ledger.waitEnded(timedOut(waited))),
			).pipe(
				Effect.matchEffect({
					onFailure: (error) => resultOf(Out.error(error), true),
					onSuccess: (waited) => Waiting.reply(waited, ctx.hasPendingMessages()),
				}),
			);

			return runtime.run(tool);
		},
	}) satisfies ToolDefinition<typeof WaitParams, JsonValue>;

const register = (
	pi: Pick<ExtensionAPI, "registerTool">,
	runtime: Runtime,
	self: Self,
	{ dir, fast }: Place & { readonly fast?: FastAccess },
	readOnly: boolean,
) => {
	const tools = {
		serve: serveTool(runtime),
		watch: watchTool(runtime, { dir }),
		group: groupTool(runtime),
		cancel: cancelTool(runtime),
		wait: waitTool(runtime),
		delegate: canDelegate({ level: self.level, readOnly })
			? Option.some(delegateTool(runtime, { dir }, fast))
			: Option.none(),
	};

	pi.registerTool(tools.serve);
	pi.registerTool(tools.watch);
	pi.registerTool(tools.group);
	pi.registerTool(tools.cancel);
	pi.registerTool(tools.wait);

	for (const delegate of Option.toArray(tools.delegate)) {
		pi.registerTool(delegate);
	}

	return tools;
};

export type Registered = ReturnType<typeof register>;

export type ToolServices = BriefSources | ClaudeUsage | SourceStamp;

export const toolParams = {
	delegate: delegateParams,
	watch: WatchParams,
	serve: ServeParams,
};

export const Tools = {
	register,
	delegate: delegateTool,
	serve: serveTool,
	watch: watchTool,
	wait: waitTool,
	layer: Layer.mergeAll(briefSourcesLayer, claudeUsageFetchLayer, sourceStampLayer),
};
