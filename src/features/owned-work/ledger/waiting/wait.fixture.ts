import { expect } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { BriefSources } from "#src/client/brief-sources/index.ts";
import { Gh } from "#src/client/github/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Act } from "#src/features/owned-work/ledger/act.fixture.ts";
import { Ledger } from "#src/features/owned-work/ledger/index.ts";
import { Out } from "#src/features/owned-work/ledger/out/index.ts";
import { type World, showAll } from "#src/features/owned-work/ledger/world.fixture.ts";
import { Tools } from "#src/features/owned-work/session/index.ts";
import { type LedgerFailure, WorkRef } from "#src/features/owned-work/work.ts";
import type { Peeked, Waited } from "./index.ts";

const noneIfEmpty = (shown: string) => (shown === "" ? "none" : shown);

const showWaited = ({ results, running }: Waited): string =>
	`${noneIfEmpty(showAll(results))} | running ${noneIfEmpty(Arr.join(running, ", "))}`;

const showPeeked = ({ ready, running }: Peeked): string =>
	`ready ${noneIfEmpty(Arr.join(ready, ", "))} | running ${noneIfEmpty(Arr.join(running, ", "))}`;

type Scope = Option.Option<ReadonlyArray<WorkRef>>;

const starts =
	(replyOf: (world: World, scope: Scope, stop: Effect.Effect<void>) => Effect.Effect<string, LedgerFailure>) =>
	(refs?: ReadonlyArray<string>) =>
		Act.Drive({
			run: (world) =>
				Effect.gen(function* () {
					const stop = yield* Latch.make();
					const scope = Option.map(Option.fromUndefinedOr(refs), Arr.map(WorkRef));

					const reply = Effect.match(replyOf(world, scope, stop.await), {
						onFailure: (error) => Out.error(error).message,
						onSuccess: (shown) => shown,
					});

					world.waits.push({ reply: yield* Effect.forkIn(reply, world.scope), stop });
				}),
		});

export const waitStarts = starts((world, scope, stop) =>
	world.ledger.wait(scope, stop).pipe(
		Effect.tap(({ results }) => Effect.sync(() => world.delivered.push(...results))),
		Effect.map(showWaited),
	),
);

export const peekStarts = starts((world, scope, stop) => Effect.map(world.ledger.peek(scope, stop), showPeeked));

const firstWait = (world: World) => Effect.orDie(Effect.fromNullishOr(world.waits[0]));

export const waitStops = Act.Drive({ run: (world) => Effect.flatMap(firstWait(world), ({ stop }) => stop.open) });

export const waitsBlocking = (expected: number) =>
	Act.Drive({
		run: (world) =>
			Effect.sync(() => {
				expect(Arr.filter(world.waits, ({ reply }) => reply.pollUnsafe() === undefined).length).toBe(expected);
			}),
	});

const firstReply = (world: World) =>
	Effect.gen(function* () {
		const { reply } = yield* firstWait(world);
		const got = yield* Fiber.join(reply);

		world.waits.shift();

		return got;
	});

export const waitReturns = (expected: string) =>
	Act.Drive({
		run: (world) =>
			Effect.map(firstReply(world), (got) => {
				expect(got).toBe(expected);
			}),
	});

export const waitEnds = Act.Drive({ run: (world) => Effect.asVoid(firstReply(world)) });

const toolHostOf = (world: World) =>
	piHost(
		Layer.mergeAll(
			Layer.succeed(Ledger, world.ledger),
			Layer.mock(Gh)({}),
			Layer.mock(BriefSources)({}),
			Layer.mock(ClaudeUsage)({}),
			Layer.mock(SourceStamp)({}),
			NodeServices.layer,
		),
	);

type ToolReply = Awaited<ReturnType<ReturnType<typeof Tools.wait>["execute"]>>;

const Refused = Schema.Struct({ message: Schema.String });

const Replied = Schema.Struct({ results: Schema.Array(Schema.Struct({ ref: Schema.String })) });

const showTool = ({ content, details, isError }: ToolReply) => {
	if (isError) {
		return Effect.map(Schema.decodeUnknownEffect(Refused)(details), ({ message }) => `refused: ${message}`);
	}

	return Effect.map(Schema.decodeUnknownEffect(Replied)(details), ({ results }) => {
		const refs = Arr.map(results, ({ ref }) => ref);
		const notes = Arr.map(Arr.drop(content, results.length), ({ text }) => text);

		return `${noneIfEmpty(Arr.join(refs, ", "))} | ${Arr.join(notes, " ")}`;
	});
};

interface ToolWait {
	readonly of?: ReadonlyArray<string>;
	readonly timeout: number;
	readonly stoppedBy?: "escape" | "message";
	readonly expect: string;
}

export const waitToolReturns = ({ of, timeout, stoppedBy, expect: expected }: ToolWait) =>
	Act.Drive({
		run: (world) => {
			const escape = new AbortController();
			const named = of === undefined ? {} : { of: Arr.map(of, (ref) => ({ ref })) };
			const ctx = { hasPendingMessages: () => stoppedBy === "message" };

			if (stoppedBy === "escape") {
				escape.abort();
			}

			const called = (host: ReturnType<typeof toolHostOf>) =>
				Effect.promise(() =>
					Tools.wait(host).execute("call", { ...named, timeout }, escape.signal, undefined, ctx),
				);

			const shown = Effect.acquireUseRelease(
				Effect.sync(() => toolHostOf(world)),
				(host) => Effect.flatMap(called(host), showTool),
				(host) => Effect.promise(() => host.dispose()),
			);

			return shown.pipe(
				Effect.orDie,
				Effect.flatMap((got) =>
					Effect.sync(() => {
						expect(got).toBe(expected);
					}),
				),
			);
		},
	});

export const waitTimedOut = Act.Drive({ run: (world) => world.ledger.waitEnded(true) });

export const together = (...acts: ReadonlyArray<Act>) =>
	Act.Drive({ run: (_world, perform) => Effect.asVoid(Effect.forEach(acts, perform, { concurrency: "unbounded" })) });
