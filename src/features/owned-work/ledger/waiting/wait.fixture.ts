import { expect } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import * as Option from "effect/Option";

import { Act } from "#src/features/owned-work/ledger/act.fixture.ts";
import type { LedgerFailure } from "#src/features/owned-work/ledger/ledger.ts";
import { Out } from "#src/features/owned-work/ledger/out/index.ts";
import { showAll, type World } from "#src/features/owned-work/ledger/world.fixture.ts";
import { WorkRef } from "#src/features/owned-work/work.ts";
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

export const together = (...acts: ReadonlyArray<Act>) =>
	Act.Drive({ run: (_world, perform) => Effect.asVoid(Effect.forEach(acts, perform, { concurrency: "unbounded" })) });
