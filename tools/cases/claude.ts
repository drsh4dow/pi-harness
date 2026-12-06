import type { AssistantMessage, SimpleStreamOptions } from "@earendil-works/pi-ai";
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

import {
	type AccountId,
	accountProvider,
	accounts,
	anthropicOf,
	isRateLimited,
} from "#src/features/claude-accounts/index.ts";
import { aliases } from "#src/features/owned-work/index.ts";
import type { Ask, Call } from "./run.ts";

type Limits = ReadonlyMap<AccountId, DateTime.Utc>;

type Turn =
	| { readonly kind: "send"; readonly account: AccountId }
	| { readonly kind: "wait"; readonly until: DateTime.Utc };

const { provider: home, id: modelId } = aliases.mechanical;

const order = Arr.dedupe(
	Arr.prepend(
		Arr.map(accounts, ({ id }) => id),
		home,
	),
);

const request = { maxTokens: 1024, reasoning: "low" } as const satisfies SimpleStreamOptions;

export const modelIdentity = Arr.join(
	[`${home}/${modelId}`, ...Arr.map(Rec.toEntries(request), ([name, value]) => `${name} ${String(value)}`)],
	", ",
);

const unnamedResetWait = { minutes: 1 };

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
		: Effect.succeed(
				Arr.join(
					Arr.flatMap(reply.content, (block) => (block.type === "text" ? [block.text] : [])),
					"",
				),
			);

export const askClaude = Effect.fn("askClaude")(function* ({
	fetch = globalThis.fetch,
	...auth
}: Pick<CreateModelRuntimeOptions, "authPath"> & { readonly fetch?: typeof globalThis.fetch }) {
	const limits = MutableRef.make<Limits>(new Map());

	const limit = (account: AccountId, back: DateTime.Utc) => {
		MutableRef.update(limits, (current) => new Map(current).set(account, back));
	};

	const runtime = yield* Effect.acquireRelease(
		Effect.promise(() => ModelRuntime.create({ ...auth, modelsPath: Function.constNull() })),
		(created) => Effect.promise(() => created.settleCredentialWrites()),
	);

	const anthropic = anthropicOf();

	for (const account of accounts) {
		runtime.registerNativeProvider(
			accountProvider({
				anthropic,
				account,
				limited: (back) => {
					limit(account.id, back);
				},
			}),
		);
	}

	yield* Effect.promise(() => runtime.listCredentials());

	const send = Effect.fn("send")(function* (account: AccountId, { systemPrompt, question }: Call) {
		const model = yield* Effect.mapError(Effect.fromNullishOr(runtime.getModel(account, modelId)), () => ({
			message: `${account} has no ${modelId}`,
		}));

		const timestamp = yield* Clock.currentTimeMillis;
		const context = { systemPrompt, messages: [{ role: "user" as const, content: question, timestamp }] };

		return yield* Effect.tryPromise({
			try: (signal) => runtime.completeSimple(model, context, { ...request, fetch, signal }),
			catch: (cause) => ({ message: `${account}: ${String(cause)}` }),
		});
	});

	const ask: Ask<never> = (call) =>
		Effect.gen(function* () {
			const sentAt = yield* DateTime.now;
			const turn = turnOf(MutableRef.get(limits), sentAt);

			if (turn.kind === "wait") {
				yield* Effect.sleep(DateTime.distance(sentAt, turn.until));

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
