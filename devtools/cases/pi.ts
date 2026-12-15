import { type AssistantMessage, type Provider, contentText } from "@earendil-works/pi-ai";
import { type CreateModelRuntimeOptions, ModelRuntime } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as MutableRef from "effect/MutableRef";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";

import { unnamedResetWait } from "#src/client/providers/index.ts";
import {
	type AccountId,
	type Limits,
	accountProviders,
	accounts,
	isRateLimited,
} from "#src/features/claude-accounts/index.ts";
import { aliases } from "#src/features/owned-work/index.ts";
import type { Ask, Call } from "./run.ts";

type Turn =
	| { readonly kind: "send"; readonly account: AccountId }
	| { readonly kind: "wait"; readonly until: DateTime.Utc };

type Connection = Pick<CreateModelRuntimeOptions, "authPath"> & { readonly fetch?: typeof globalThis.fetch };

const opus = { ...aliases.opus, request: { maxTokens: 1024, reasoning: "low" } } as const;
const astra = { ...aliases.astra, request: { reasoning: "high", transport: "sse" } } as const;

type Model = typeof opus | typeof astra;

const identityOf = ({ provider, id, request }: Model) => {
	const options = Rec.toEntries<string, string | number>(request);

	return Arr.join([`${provider}/${id}`, ...Arr.map(options, ([name, value]) => `${name} ${String(value)}`)], ", ");
};

export const opusIdentity = identityOf(opus);
export const astraIdentity = identityOf(astra);

const order = Arr.dedupe(
	Arr.prepend(
		Arr.map(accounts, ({ id }) => id),
		opus.provider,
	),
);

const turnOf = (limits: Limits, now: DateTime.Utc): Turn => {
	const backAt = (account: AccountId) => limits.get(account) ?? now;

	return Option.match(
		Arr.findFirst(order, (account) => !DateTime.isGreaterThan(backAt(account), now)),
		{
			onSome: (account): Turn => ({ kind: "send", account }),
			onNone: (): Turn => ({ kind: "wait", until: backAt(Arr.min(order, Order.mapInput(DateTime.Order, backAt))) }),
		},
	);
};

const limitedSince = (limits: Limits, account: AccountId, sentAt: DateTime.Utc) =>
	Option.exists(Option.fromUndefinedOr(limits.get(account)), (back) => DateTime.isGreaterThan(back, sentAt));

const answerOf = (reply: AssistantMessage) =>
	reply.stopReason === "error" || reply.stopReason === "aborted"
		? Effect.fail({ message: reply.errorMessage ?? reply.stopReason })
		: Effect.succeed(contentText(reply.content, ""));

const sender = Effect.fn("sender")(function* (
	{ fetch = globalThis.fetch, ...auth }: Connection,
	{ id, request }: Model,
	providers: ReadonlyArray<Provider> = [],
) {
	const runtime = yield* Effect.acquireRelease(
		Effect.promise(() => ModelRuntime.create({ ...auth, modelsPath: Function.constNull() })),
		(created) => Effect.promise(() => created.settleCredentialWrites()),
	);

	for (const provider of providers) {
		runtime.registerNativeProvider(provider);
	}

	yield* Effect.promise(() => runtime.listCredentials());

	return Effect.fn("send")(function* (provider: string, { systemPrompt, question }: Call) {
		const model = yield* Effect.mapError(Effect.fromNullishOr(runtime.getModel(provider, id)), () => ({
			message: `${provider} has no ${id}`,
		}));

		const timestamp = yield* Clock.currentTimeMillis;
		const context = { systemPrompt, messages: [{ role: "user" as const, content: question, timestamp }] };

		return yield* Effect.tryPromise({
			try: (signal) => runtime.completeSimple(model, context, { ...request, fetch, signal }),
			catch: (cause) => ({ message: `${provider}: ${String(cause)}` }),
		});
	});
});

export const askAstra = Effect.fn("askAstra")(function* (connection: Connection) {
	const send = yield* sender(connection, astra);
	const ask: Ask<never> = (call) => Effect.flatMap(send(astra.provider, call), answerOf);

	return ask;
});

export const askClaude = Effect.fn("askClaude")(function* (connection: Connection) {
	const limits = MutableRef.make<Limits>(new Map());

	const limit = (account: AccountId, back: DateTime.Utc) => {
		MutableRef.update(limits, (current) => new Map(current).set(account, back));
	};

	const send = yield* sender(connection, opus, accountProviders(limit));

	const ask: Ask<never> = (call) =>
		Effect.gen(function* () {
			const sentAt = yield* DateTime.now;
			const turn = turnOf(MutableRef.get(limits), sentAt);

			if (turn.kind === "wait") {
				yield* sentAt.pipe(DateTime.distance(turn.until), Effect.sleep);

				return yield* ask(call);
			}

			const reply = yield* send(turn.account, call);

			if (!isRateLimited(reply)) {
				return yield* answerOf(reply);
			}

			const now = yield* DateTime.now;

			if (!limitedSince(MutableRef.get(limits), turn.account, sentAt)) {
				limit(turn.account, DateTime.add(now, unnamedResetWait));
			}

			return yield* ask(call);
		});

	return ask;
});
