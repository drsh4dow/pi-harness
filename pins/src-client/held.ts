import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { claimHeld, heldEvents } from "#src/client/agy/index.ts";
import { cacheHomeOf } from "#src/primitives/env.ts";

const events = ["PreToolUse edit .ts", "a/b%c", "commit"];

const program = Effect.gen(function* () {
	const cacheHome = Option.getOrThrow(cacheHomeOf(process.env));
	const conversation = { cacheHome, conversationId: "conv-1" };
	const before = yield* heldEvents(conversation);
	const first = yield* claimHeld({ conversation, events });
	const second = yield* claimHeld({ conversation, events: ["commit", "push"] });
	const after = yield* heldEvents(conversation);
	const elsewhere = yield* heldEvents({ cacheHome, conversationId: "conv-2" });

	console.log(
		JSON.stringify({
			cacheHome,
			before: [...before].sort(),
			first,
			second,
			after: [...after].sort(),
			elsewhere: [...elsewhere],
		}),
	);
});

await Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)));
