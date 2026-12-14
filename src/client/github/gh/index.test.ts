import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { Gh, GhError, ghLayer, ghLayerFor, isTransient, patchIdOf } from "./index.ts";

const diff = (hunk: string, lines: string) =>
	`diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n${hunk}\n${lines}\n`;

const patch = " a\n-b\n+c\n d";

const spaced = Str.replace("+c", "+c ")(patch);

const changedContext = Str.replace(" a", " z")(patch);

const diffs = [
	diff("@@ -1,3 +1,3 @@", patch),
	diff("@@ -10,3 +10,3 @@", patch),
	diff("@@ -1,3 +1,3 @@", spaced),
	diff("@@ -1,3 +1,3 @@", changedContext),
];

const scratch = scratchFolder("gh-client-test");

const origin = `${scratch}/origin`;

const fakeGhWithLocalOrigin = ChildProcessSpawner.ChildProcessSpawner.pipe(
	Effect.map((real) =>
		ChildProcessSpawner.make((command) => {
			if (!ChildProcess.isStandardCommand(command)) {
				return real.spawn(command);
			}

			const program = command.command === "gh" ? `${scratch}/gh` : command.command;

			const env = {
				...command.options.env,
				GIT_CONFIG_COUNT: "1",
				GIT_CONFIG_KEY_0: `url.file://${origin}.insteadOf`,
				GIT_CONFIG_VALUE_0: "https://github.com/o/r.git",
			};

			return real.spawn(ChildProcess.make(program, command.args, { ...command.options, env, extendEnv: true }));
		}),
	),
	Layer.effect(ChildProcessSpawner.ChildProcessSpawner),
);

const runtime = ghLayer.pipe(
	Layer.provideMerge(Layer.provideMerge(fakeGhWithLocalOrigin, NodeServices.layer)),
	ManagedRuntime.make,
);

test("the patch identity holds across moved lines, and changes with whitespace or a changed line of context", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const [base, ...others] = yield* Effect.forEach(diffs, patchIdOf);

			expect(Arr.map(others, (id) => id === base)).toEqual([true, false, false]);
		}),
	));

const identity = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];

const git = (...args: ReadonlyArray<string>) =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
		spawner.string(ChildProcess.make("git", ["-C", origin, ...identity, ...args])),
	);

const commit = (file: string, body: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${origin}/${file}`, body)).pipe(
		Effect.andThen(git("add", ".")),
		Effect.andThen(git("commit", "-q", "-m", file)),
		Effect.andThen(git("rev-parse", "HEAD")),
		Effect.map(Str.trim),
	);

const binariesWithOneShortBlobId = ["\0binary 2755\n", "\0binary 32916\n"] as const;

const [sevenBinary, nineBinary] = binariesWithOneShortBlobId;

const branch = (name: string, from: string, binary: string) =>
	git("checkout", "-q", "-b", name, from).pipe(
		Effect.andThen(commit("f", "a\nc\nd\n")),
		Effect.andThen(commit("g", binary)),
	);

const repository = Effect.gen(function* () {
	yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeDirectory(origin, { recursive: true }));
	yield* git("init", "-q", "-b", "main");

	const mergeBase = yield* commit("f", "a\nb\nd\n");
	const seven = yield* branch("seven", mergeBase, sevenBinary);
	const nine = yield* branch("nine", mergeBase, nineBinary);

	yield* git("checkout", "-q", "main");

	const base = yield* commit("other", "moved on\n");

	return { base, mergeBase, seven, nine };
});

const viewJson = (number: string, head: string) =>
	`{"url":"https://github.com/o/r/pull/${number}","baseRefName":"main","headRefOid":"${head}","reviewDecision":"","reviews":[],"statusCheckRollup":[],"state":"OPEN"}`;

type Repository = Effect.Success<typeof repository>;

const fakeGh = ({ base, mergeBase, seven, nine }: Repository) => `#!/bin/sh
case "$*" in
"pr diff 7"|"pr diff 9") echo "could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of files (300)." >&2; echo "PullRequest.diff too_large" >&2; exit 1 ;;
"pr diff 8") printf '%s' '${diff("@@ -1,3 +1,3 @@", patch)}' ;;
"pr view "*baseRefOid*) echo ${base} ;;
"pr view 7 "*) echo '${viewJson("7", seven)}' ;;
"pr view 9 "*) echo '${viewJson("9", nine)}' ;;
"api repos/o/r/compare/${base}...${seven} "*|"api repos/o/r/compare/${base}...${nine} "*) echo ${mergeBase} ;;
*) echo "unexpected gh $*" >&2; exit 2 ;;
esac
`;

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

const threeDot = (base: string, head: string) =>
	Effect.flatMap(git("diff", "--full-index", `${base}...${head}`), patchIdOf);

test("a pull request whose diff GitHub refuses as too large gets the patch id of its full merge-base diff, and others keep gh's diff", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const ends = yield* repository;

			yield* fs.writeFileString(`${scratch}/gh`, fakeGh(ends), { mode: 0o755 });

			const expected = [
				yield* threeDot(ends.base, ends.seven),
				yield* threeDot(ends.base, ends.nine),
				yield* patchIdOf(diff("@@ -1,3 +1,3 @@", patch)),
			];

			const gh = yield* Gh;
			const ids = [yield* gh.patchId("7"), yield* gh.patchId("9"), yield* gh.patchId("8")];

			expect(ids).toEqual(expected);
		}),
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
