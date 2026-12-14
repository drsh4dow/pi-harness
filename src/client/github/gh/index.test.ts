import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { Gh, GhError, ghLayer, ghLayerFor, isTransient } from "./index.ts";

const viewJson = (number: string, head: string) =>
	`{"url":"https://github.com/o/r/pull/${number}","baseRefName":"main","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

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

test("a client for a named gh binary runs that binary for its reads, never the gh on PATH", () => {
	const ran: Array<string> = [];

	const recording = ChildProcessSpawner.ChildProcessSpawner.pipe(
		Effect.map((real) =>
			ChildProcessSpawner.make((command) => {
				const script = `echo '${viewJson("12", "h12")}'`;

				if (ChildProcess.isStandardCommand(command)) {
					ran.push(Arr.join([command.command, ...Arr.filter(command.args, Predicate.isString)], " "));
				}

				return real.spawn(ChildProcess.make("sh", ["-c", script]));
			}),
		),
		Layer.effect(ChildProcessSpawner.ChildProcessSpawner),
	);

	const client = Layer.provide(ghLayerFor("/opt/real/gh"), Layer.provideMerge(recording, NodeServices.layer));

	return Effect.gen(function* () {
		const { base } = yield* Effect.flatMap(Gh, (gh) => gh.view("feat/merge-fix"));

		expect({ base, ran }).toEqual({
			base: "main",
			ran: [
				`/opt/real/gh pr view feat/merge-fix --json url,baseRefName,headRefOid,reviewDecision,reviews,statusCheckRollup,state`,
			],
		});
	}).pipe(Effect.provide(client), Effect.runPromise);
});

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
