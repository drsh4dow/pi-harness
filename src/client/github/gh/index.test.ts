import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { Gh, GhError, ghLayer, isTransient } from "./index.ts";

const viewJson = (number: string, head: string) =>
	`{"url":"https://github.com/o/r/pull/${number}","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

const fakeGhWithOneBranch = ChildProcessSpawner.ChildProcessSpawner.pipe(
	Effect.map((real) =>
		ChildProcessSpawner.make((command) => {
			const script = `case "$1 $2 $3" in "pr view feature-x") echo '${viewJson("12", "h12")}' ;; *) exit 2 ;; esac`;
			const args = ChildProcess.isStandardCommand(command) ? command.args : [];

			return real.spawn(ChildProcess.make("sh", ["-c", script, "gh", ...args]));
		}),
	),
	Layer.effect(ChildProcessSpawner.ChildProcessSpawner),
);

const ghWithOneBranch = Layer.provide(ghLayer, Layer.provideMerge(fakeGhWithOneBranch, NodeServices.layer));

test("view of a branch name reads that branch's pull request", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { ref, head } = yield* Effect.flatMap(Gh, (gh) => gh.view("feature-x"));

			expect({ ref, head }).toEqual({ ref: "o/r#12", head: "h12" });
		}).pipe(Effect.provide(ghWithOneBranch)),
	));

const failures = [
	{ why: "HTTP 504: 504 Gateway Timeout (https://api.github.com/graphql)", transient: true },
	{ why: "HTTP 502: Bad Gateway (https://api.github.com/repos/o/r/pulls/7)", transient: true },
	{ why: "HTTP 503: Service Unavailable (https://api.github.com/graphql)", transient: true },
	{
		why: 'Post "https://api.github.com/graphql": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused',
		transient: true,
	},
	{ why: 'Post "https://api.github.com/graphql": read: connection reset by peer', transient: true },
	{
		why: "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com",
		transient: true,
	},
	{ why: "Something went wrong while executing your query. This may be the result of a timeout.", transient: true },
	{ why: "HTTP 401: Bad credentials (https://api.github.com/graphql)", transient: false },
	{
		why: "GraphQL: Could not resolve to a PullRequest with the number of 503. (repository.pullRequest)",
		transient: false,
	},
	{ why: 'no pull requests found for branch "main"', transient: false },
];

test.each(failures)("gh failing with $why is transient: $transient", ({ why, transient }) => {
	expect(GhError.make({ args: ["gh", "pr", "view"], why }).pipe(isTransient)).toBe(transient);
});
