import { type Api, type Model, type Usage, uuidv7 } from "@earendil-works/pi-ai";
import {
	type ExtensionContext,
	type SessionBeforeCompactEvent,
	type SessionBeforeCompactResult,
	convertToLlm,
	serializeConversation,
} from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { agyProvider } from "#src/client/agy/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { readState } from "#src/client/state-folder/index.ts";
import { selfFromEnv } from "#src/features/owned-work/index.ts";
import { changedWork, lastFolder } from "#src/features/state-folder/index.ts";
import {
	Anchor,
	Narrative,
	type Parts,
	type Prior,
	Reply,
	carriedNote,
	detailsOf,
	filesOf,
	narrativeFrom,
	priorOf,
	promptOf,
	replyOf,
	summaryOf,
	systemPrompt,
	taskOf,
	totalUsage,
} from "./summary.ts";

type Env = Readonly<Record<string, string | undefined>>;

type StreamSimple = ExtensionContext["modelRegistry"]["streamSimple"];

type Compacted = Required<Pick<SessionBeforeCompactResult, "compaction">>;

interface Caller {
	readonly model: Model<Api> | undefined;
	readonly modelRegistry: {
		readonly streamSimple: (...args: Parameters<StreamSimple>) => Pick<ReturnType<StreamSimple>, "result">;
	};
}

const anchorOf = Effect.fn("anchorOf")(
	function* (env: Env, event: SessionBeforeCompactEvent) {
		const { role } = yield* selfFromEnv(env);

		if (role !== "root") {
			return Option.map(taskOf(event), (text) => Anchor.Task({ text }));
		}

		const folder = lastFolder(event.branchEntries);

		if (Option.isNone(folder)) {
			return Option.none();
		}

		const path = `${folder.value}/STATE.md`;
		const unavailable = (reason: string) => Anchor.Unavailable({ path, reason });

		const anchor = yield* readState(env["HOME"] ?? "", folder.value).pipe(
			Effect.match({
				onFailure: unavailable,
				onSuccess: Option.match({
					onNone: () => unavailable("file missing"),
					onSome: (text: string) => Anchor.State({ path, text }),
				}),
			}),
		);

		return Option.some(anchor);
	},
	Effect.catchCause((cause) =>
		Effect.as(
			Effect.logWarning("the compaction summary carries no anchor, reading it failed", cause),
			Option.none<Anchor>(),
		),
	),
);

interface Attempt {
	readonly reply: Reply;
	readonly usage: ReadonlyArray<Usage>;
}

const attempt = Effect.fn("attempt")(function* ({
	ctx,
	model,
	signal,
	text,
}: {
	readonly ctx: Caller;
	readonly model: Model<Api>;
	readonly signal: AbortSignal;
	readonly text: string;
}) {
	const timestamp = yield* Clock.currentTimeMillis;

	const call = Effect.tryPromise({
		try: () =>
			ctx.modelRegistry
				.streamSimple(
					model,
					{
						systemPrompt,
						messages: [{ role: "user", content: [{ type: "text", text }], timestamp }],
					},
					{
						signal,
						cacheRetention: "none",
						sessionId: uuidv7(),
					},
				)
				.result(),
		catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
	});

	return yield* Effect.match(call, {
		onFailure: (error): Attempt => ({
			reply: Reply.Failed({ reason: `the model call failed: ${error}` }),
			usage: [],
		}),
		onSuccess: (message): Attempt => ({ reply: replyOf(message), usage: [message.usage] }),
	});
});

const retryingOver = Effect.fn("retryingOver")(function* (
	ask: (overrun: Option.Option<number>) => Effect.Effect<Attempt>,
) {
	const first = yield* ask(Option.none());

	if (!Reply.$is("Over")(first.reply)) {
		return first;
	}

	const second = yield* ask(Option.some(first.reply.chars));

	return { reply: second.reply, usage: [...first.usage, ...second.usage] };
});

const narrativeCall = Effect.fn("narrativeCall")(
	function* ({
		event,
		ctx,
		prior,
		anchor,
	}: {
		readonly event: SessionBeforeCompactEvent;
		readonly ctx: Caller;
		readonly prior: Prior;
		readonly anchor: Option.Option<Anchor>;
	}) {
		const { model } = ctx;

		if (model === undefined) {
			return { reply: Reply.Failed({ reason: "the session has no model" }), usage: [] };
		}

		const { messagesToSummarize, turnPrefixMessages } = event.preparation;
		const conversation = serializeConversation(convertToLlm([...messagesToSummarize, ...turnPrefixMessages]));
		const customInstructions = Option.fromNullishOr(event.customInstructions);

		return yield* retryingOver((overrun) =>
			attempt({
				ctx,
				model,
				signal: event.signal,
				text: promptOf({ prior: prior.narrative, conversation, anchor, customInstructions, overrun }),
			}),
		);
	},
	Effect.catchCause((cause) =>
		Effect.succeed<Attempt>({ reply: Reply.Failed({ reason: `writing it failed: ${String(cause)}` }), usage: [] }),
	),
);

const compact = Effect.fn("compact")(function* ({
	env,
	event,
	ctx,
}: {
	readonly env: Env;
	readonly event: SessionBeforeCompactEvent;
	readonly ctx: Caller;
}) {
	const { preparation, branchEntries } = event;
	const prior = priorOf({ branch: branchEntries, previousSummary: preparation.previousSummary });
	const anchor = yield* anchorOf(env, event);
	const { reply, usage } = yield* narrativeCall({ event, ctx, prior, anchor });
	const narrative = narrativeFrom({ reply, prior: prior.narrative });

	if (Narrative.$is("Carried")(narrative)) {
		yield* Effect.logWarning(`${carriedNote}, because ${narrative.reason}`);
	}

	const parts: Parts = {
		switched: changedWork(branchEntries),
		narrative,
		anchor,
		files: filesOf({ prior: prior.files, fileOps: preparation.fileOps }),
	};

	return {
		compaction: {
			summary: summaryOf(parts),
			firstKeptEntryId: preparation.firstKeptEntryId,
			tokensBefore: preparation.tokensBefore,
			usage: totalUsage(usage),
			details: detailsOf(parts),
		},
	};
});

export const compaction =
	(env: Env) =>
	(pi: {
		readonly on: (
			event: "session_before_compact",
			handler: (event: SessionBeforeCompactEvent, ctx: Caller) => Promise<SessionBeforeCompactResult>,
		) => void;
	}) => {
		const host = piHost(NodeServices.layer);

		pi.on("session_before_compact", (event, ctx) => {
			if (ctx.model?.provider === agyProvider) {
				return Promise.resolve({ cancel: true });
			}

			return host.run<Compacted, never>(compact({ env, event, ctx }));
		});
	};
