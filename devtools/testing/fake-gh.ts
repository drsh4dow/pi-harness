import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { Gh, GhError } from "#src/client/github/index.ts";
import { ClaudeUsage, ClaudeUsageError } from "#src/client/providers/index.ts";

export const pinned = { repo: "o/r", number: 7, head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", patchId: "6499691" };

const noPullRequest = (pr: string) =>
	Effect.fail(GhError.make({ args: ["gh", "pr", "view", pr], why: "no pull requests found" }));

export const fakeGh = Layer.succeed(
	Gh,
	Gh.of({
		view: (pr) =>
			pr === "7"
				? Effect.succeed({
						...pinned,
						ref: "o/r#7",
						url: "https://github.com/o/r/pull/7",
						reviewDecision: Option.none(),
						reviews: [],
						checks: "none",
						state: "OPEN",
					})
				: noPullRequest(pr),
		patchId: (pr) => (pr === "7" ? Effect.succeed(pinned.patchId) : noPullRequest(pr)),
		stackOf: noPullRequest,
	}),
);

const unread = Effect.fail(ClaudeUsageError.make({ message: "this test reads no meters" }));

export const noMeters = Layer.mock(ClaudeUsage)({ plan: () => unread, probe: () => unread });
