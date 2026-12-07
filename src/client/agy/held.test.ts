import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { cacheHomeOf, claimHeld, type Conversation, heldEvents } from "./index.ts";

const scratch = scratchFolder("agy-held");

const conversation = (conversationId: string): Conversation => ({ cacheHome: scratch, conversationId });

test("the first claim of an event wins it and holds it for the conversation, and a second claim wins nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const here = conversation("first-wins");
			const before = yield* heldEvents(here);
			const first = yield* claimHeld({ conversation: here, events: ["edit .ts"] });
			const second = yield* claimHeld({ conversation: here, events: ["edit .ts"] });
			const after = yield* heldEvents(here);
			const elsewhere = yield* heldEvents(conversation("other"));

			expect({ before, first, second, after, elsewhere }).toEqual({
				before: new Set(),
				first: ["edit .ts"],
				second: [],
				after: new Set(["edit .ts"]),
				elsewhere: new Set(),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("of eight hooks claiming one event at once, exactly one wins it", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const here = conversation("race");

			const claims = yield* Effect.all(
				Arr.makeBy(8, () => claimHeld({ conversation: here, events: ["commit"] })),
				{
					concurrency: "unbounded",
				},
			);

			expect(Arr.flatten(claims)).toEqual(["commit"]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("event names with spaces, dots, slashes and percent signs come back as claimed", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const here = conversation("names");
			const events = ["edit .ts", ".", "..", "edit src/client/*.ts", "100% done"];
			const won = yield* claimHeld({ conversation: here, events });
			const held = yield* heldEvents(here);

			expect({ won, held }).toEqual({ won: events, held: new Set(events) });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a claim that cannot create its marker fails rather than winning nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const failure = yield* Effect.flip(
				claimHeld({ conversation: { cacheHome: "/dev/null", conversationId: "nowhere" }, events: ["commit"] }),
			);

			expect(failure._tag).toBe("PlatformError");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{ name: "XDG_CACHE_HOME wins over HOME", env: { XDG_CACHE_HOME: "/c", HOME: "/home/u" }, got: Option.some("/c") },
	{
		name: "HOME/.cache is the fallback",
		env: { XDG_CACHE_HOME: "", HOME: "/home/u" },
		got: Option.some("/home/u/.cache"),
	},
	{ name: "neither gives none", env: {}, got: Option.none() },
])("the cache home: $name", ({ env, got }) => {
	expect(cacheHomeOf(env)).toEqual(got);
});
