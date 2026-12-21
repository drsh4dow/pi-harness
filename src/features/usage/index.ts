import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

import { piHost, sessionsFolder } from "#src/client/pi/index.ts";
import {
	type ClaudeUsage,
	CodexUsage,
	OpencodeGo,
	type Window,
	antigravityUsage,
	claudeUsageFetchLayer,
	codexUsageFetchLayer,
	opencodeGoFetchLayer,
} from "#src/client/providers/index.ts";
import { estimateSince, usageLedgerFolder } from "#src/client/usage-ledger/index.ts";
import { type Account, type Login, accounts, keyOf, planOf } from "#src/features/claude-accounts/index.ts";
import { type Block, Card, type Meter, type Outcome, blockOf, readAtOf } from "./card.ts";
import { cardComponent, liveCard } from "./view.ts";

type Services = ClaudeUsage | CodexUsage | OpencodeGo | Effect.Services<typeof antigravityUsage>;

type Unreadable = Extract<Outcome, { readonly kind: "unreadable" }>;

interface Source {
	readonly account: string;
	readonly via: string;
	readonly read: (ctx: ExtensionCommandContext) => Effect.Effect<ReadonlyArray<Meter>, Unreadable["why"], Services>;
	readonly show: (outcome: Outcome) => boolean;
}

const estimateDays = 30;

const timeout = Duration.seconds(20);

const windowMeters = (windows: ReadonlyArray<Window>) =>
	Arr.map(windows, (window): Meter => ({ kind: "window", window }));

const planMeters = (ctx: ExtensionCommandContext, account: Account) =>
	Effect.map(planOf({ registry: ctx.modelRegistry, account }), (plan) => {
		const extra = Option.map(plan.spend, (spend): Meter => ({ kind: "extra", spend }));

		return [...windowMeters(plan.windows), ...Option.toArray(extra)];
	});

const claudeVia = { oauth: "usage page", "setup-token": "one-token probe" } satisfies Record<Login, string>;

const claudeSource = (account: Account): Source => ({
	account: account.id,
	via: claudeVia[account.login],
	read: (ctx) => planMeters(ctx, account),
	show: Function.constTrue,
});

const opencodeGo: Source = {
	account: "opencode-go",
	via: "OpenCode Go usage API",
	read: (ctx) =>
		Effect.gen(function* () {
			const key = yield* keyOf({ registry: ctx.modelRegistry, provider: "opencode-go" });
			const go = yield* OpencodeGo;
			const windows = yield* Effect.mapError(go.usage(key), ({ message }) => message);

			return windowMeters(windows);
		}),
	show: Function.constTrue,
};

const antigravity: Source = {
	account: "antigravity",
	via: "agy usage",
	read: () => Effect.mapBoth(antigravityUsage, { onFailure: ({ message }) => message, onSuccess: windowMeters }),
	show: Function.constTrue,
};

const codex: Source = {
	account: "openai-codex",
	via: "Codex usage API",
	read: (ctx) =>
		Effect.gen(function* () {
			const token = yield* keyOf({ registry: ctx.modelRegistry, provider: "openai-codex" });
			const client = yield* CodexUsage;
			const windows = yield* Effect.mapError(client.usage(token), ({ message }) => message);

			return windowMeters(windows);
		}),
	show: Function.constTrue,
};

const estimated = ["google", "google-ai-ultra", "openai"] as const;

const estimatedSpends = Effect.gen(function* () {
	const now = yield* DateTime.now;
	const since = DateTime.subtract(now, { days: estimateDays });
	const request = { dir: usageLedgerFolder(), sessionsDir: sessionsFolder(), providers: estimated, since, now };

	return yield* Effect.mapError(estimateSince(request), ({ message }) => message);
});

type Reading = Fiber.Fiber<Effect.Success<typeof estimatedSpends>, string>;

type Spends = Effect.Effect<Effect.Success<typeof estimatedSpends>, string>;

const sharedSpends = (fork: (read: typeof estimatedSpends) => Reading): Spends => {
	let reading = Option.none<Reading>();

	return Effect.suspend(() => {
		const inFlight = Option.filter(reading, (fiber) => fiber.pollUnsafe() === undefined);
		const fiber = Option.getOrElse(inFlight, () => fork(estimatedSpends));

		reading = Option.some(fiber);

		return Fiber.join(fiber);
	});
};

const hasReplies = (outcome: Outcome) =>
	outcome.kind === "read" && Arr.some(outcome.meters, (meter) => meter.kind === "estimate" && meter.replies > 0);

const estimateSource = (provider: (typeof estimated)[number], spends: Spends): Source => ({
	account: provider,
	via: "estimate from pi's sessions at list prices",
	read: () =>
		Effect.map(spends, (spendOf) => {
			const { usd, replies } = spendOf(provider);

			return [{ kind: "estimate", usd, replies, pastDays: estimateDays }];
		}),
	show: provider === "google" ? hasReplies : Function.constTrue,
});

const sourcesOf = (spends: Spends): ReadonlyArray<Source> => [
	...Arr.map(accounts, claudeSource),
	opencodeGo,
	antigravity,
	codex,
	...Arr.map(estimated, (provider) => estimateSource(provider, spends)),
];

const outcomeOf = (source: Source, ctx: ExtensionCommandContext) =>
	source.read(ctx).pipe(
		Effect.timeoutOrElse({
			duration: timeout,
			orElse: () => Effect.fail(`no answer in ${Duration.format(timeout)}`),
		}),
		Effect.match({
			onFailure: (why): Outcome => ({ kind: "unreadable", why }),
			onSuccess: (meters): Outcome => ({ kind: "read", meters }),
		}),
	);

const blockFor = (source: Source, ctx: ExtensionCommandContext) =>
	Effect.gen(function* () {
		const outcome = yield* outcomeOf(source, ctx);
		const now = yield* DateTime.now;

		const block = { account: source.account, via: source.via, body: blockOf({ outcome, now }) };

		return source.show(outcome) ? Option.some(block) : Option.none();
	});

const cardType = "usage";

const decodeCard = Schema.decodeUnknownOption(Card);

const widgetKey = "usage";

const spinnerEvery = Duration.millis(80);

type Host = Pick<ExtensionAPI, "appendEntry" | "registerCommand" | "registerEntryRenderer">;

const showUsage = (pi: Host, ctx: ExtensionCommandContext, sharedRead: Spends) =>
	Effect.gen(function* () {
		const spends = yield* Effect.cached(sharedRead);
		const sources = sourcesOf(spends);
		const reading = Arr.map(sources, ({ account, via }): Block => ({ account, via, body: { kind: "reading" } }));
		const live = liveCard(reading);

		yield* Effect.sync(() => {
			ctx.ui.setWidget(widgetKey, live.component);
		});

		const spinning = yield* Effect.sync(live.tick).pipe(
			Effect.repeat(Schedule.spaced(spinnerEvery)),
			Effect.forkChild,
		);

		const blocks = yield* Effect.forEach(
			sources,
			(source, index) =>
				Effect.tap(blockFor(source, ctx), (block) =>
					Effect.sync(() => {
						if (Option.isSome(block)) {
							live.update(index, block.value);
						} else {
							live.omit(index);
						}
					}),
				),
			{ concurrency: "unbounded" },
		);

		yield* Fiber.interrupt(spinning);

		const now = yield* DateTime.now;
		const card: Card = { readAt: readAtOf(now), blocks: Arr.getSomes(blocks) };

		yield* Effect.sync(() => {
			pi.appendEntry(cardType, card);
		});
	}).pipe(
		Effect.ensuring(
			Effect.sync(() => {
				ctx.ui.setWidget(widgetKey, undefined);
			}),
		),
	);

export const usage = (
	pi: Host & { readonly on: (event: "session_shutdown", handler: () => Promise<void>) => void },
) => {
	const clients = Layer.mergeAll(claudeUsageFetchLayer, opencodeGoFetchLayer, codexUsageFetchLayer);
	const host = clients.pipe(Layer.merge(NodeServices.layer), piHost);
	const sharedRead = sharedSpends(host.fork);

	pi.registerEntryRenderer(cardType, (entry, _options, theme) =>
		decodeCard(entry.data).pipe(
			Option.map((card) => cardComponent({ card, theme })),
			Option.getOrUndefined,
		),
	);

	pi.registerCommand("usage", {
		description:
			"Show what every account has used: Claude plans, extra usage, OpenCode Go, Antigravity, Codex limits, Google, Google AI Ultra and OpenAI spend",
		handler: (_args, ctx) => host.run(showUsage(pi, ctx, sharedRead)),
	});

	pi.on("session_shutdown", () => host.dispose());
};
