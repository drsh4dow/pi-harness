import { type JsonValue, uuidv7 } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type { Static } from "typebox";

import { type BriefSources, briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { type PiHost, makeSessionFolder, toolResult } from "#src/client/pi/index.ts";
import { type ClaudeUsage, claudeUsageFetchLayer } from "#src/client/providers/index.ts";
import { type SourceStamp, sourceStampLayer } from "#src/client/source-stamp/index.ts";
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
	type BadDelegate,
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

const delegateTool = (runtime: Runtime, place: Place) =>
	({
		name: "delegate",
		label: "delegate",
		description: "Start a worker on one task. It wakes you with its answer.",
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

							yield* modelOf(ctx, modelKeyOf(continuation.brief.model));

							return yield* ledger.start(continuation);
						}

						const fresh = yield* freshCall(call);
						const { brief, cwd } = yield* parseCall(ctx, fresh);
						const childSession = { ...place, cwd, id: uuidv7() };
						const group = Option.fromUndefinedOr(call.group);

						return yield* ledger.start(StartRequest.Delegate({ brief, childSession, group }));
					}),
				Out.handle,
			),
	}) satisfies ToolDefinition<DelegateParams, JsonValue>;

const serveTool = (runtime: Runtime) =>
	({
		name: "serve",
		label: "serve",
		description:
			"Start a long-running command, such as a dev server. It runs until you cancel it, or until the group holding it settles. Its pane is the human's live view of the command.",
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
			"Start a command that wakes you once it exits, with its exit code, last lines, and log path. Copy the log after the wake when you need it as evidence. Its pane is the human's live view of the command.",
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
		description: "Move work you hold into one group, which wakes you instead of its members.",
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
		description:
			"Cancel work and everything a group holds, killing its processes. Returns results not yet woken to you.",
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
			"Wait in this turn for jobs you hold to settle. Each result comes back in the reply as its wake would bring it, and does not wake you again. It returns at once when a result already waits or nothing you hold runs, early when the human sends a message or presses Escape, and on timeout with the jobs that still run.",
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
	place: Place,
	readOnly: boolean,
) => {
	const tools = {
		serve: serveTool(runtime),
		watch: watchTool(runtime, place),
		group: groupTool(runtime),
		cancel: cancelTool(runtime),
		wait: waitTool(runtime),
		delegate: canDelegate({ level: self.level, readOnly })
			? Option.some(delegateTool(runtime, place))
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
