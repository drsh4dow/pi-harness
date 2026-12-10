import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { Gh, type PrView } from "./index.ts";
import { pin } from "./pin.ts";

const open: PrView = {
	repo: "o/r",
	number: 1,
	ref: "o/r#1",
	url: "https://github.com/o/r/pull/1",
	head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	reviewDecision: Option.none(),
	reviews: [{ author: "bot", state: "COMMENTED", submittedAt: "2026-11-14T12:00:00Z" }],
	checks: "pending",
	state: "OPEN",
};

test("a pin whose head moves while it reads the diff refuses, naming both heads", () => {
	const moved = { ...open, head: "4b7d113bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" };
	const reads = [open, moved];
	const view = () => Effect.sync(() => reads.shift() ?? moved);

	const layer = Layer.succeed(
		Gh,
		Gh.of({ view, patchId: () => Effect.succeed("6499691"), stackOf: () => Effect.succeed([]) }),
	);

	const check = Effect.gen(function* () {
		const { why } = yield* Effect.flip(pin("1"));

		expect(why).toBe(
			`its head moved from ${open.head} to ${moved.head} while it was pinned, so start the verifier again`,
		);
	});

	return check.pipe(Effect.provide(layer), Effect.runPromise);
});
