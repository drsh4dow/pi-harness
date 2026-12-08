import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Design, PiCli } from "#src/client/pi/index.ts";
import type { RunSpec } from "#src/client/terminals/index.ts";
import { type ChildRole, inheritedEnv, launch } from "#src/features/owned-work/child.ts";
import { StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { Act, type Row, runRow } from "./ledger.fixture.ts";
import { commandSpec } from "./ledger.ts";
import { exit, killed, node, sessionRoot } from "./world.fixture.ts";

const { Hook, Start, Answer, Cancel, TurnEnds, Wakes, Leftovers } = Act;

const { AgyLaunched, AnswerFiles, VerdictRecords } = Act;

const runs = Hook({ event: "run starts" });

const idles = Hook({ event: "goes idle" });

const delegate = Start({ kind: "delegate" });

const rows: ReadonlyArray<Row> = [
	{
		name: "a root's child starts at level 2, and its answer followed by an empty closing message is done with that answer",
		role: "root",
		acts: [
			runs,
			delegate,
			Act.SpawnLevels({ expect: ["delegate-1 at level 2"] }),
			Answer({ terminal: "t1", text: "a", closing: "", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: a" }),
		],
	},
	{
		name: "a child whose last provider call errored after its answer settles failed with the provider's error",
		role: "root",
		acts: [
			runs,
			delegate,
			Answer({ terminal: "t1", text: "a", closing: "", stopReason: "error", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 failed: errored: 429 rate limit" }),
		],
	},
	{
		name: "a child whose last provider call errored and that was then killed by SIGKILL settles failed: oom",
		role: "root",
		acts: [
			runs,
			delegate,
			Answer({ terminal: "t1", text: "a", stopReason: "error", end: killed(9) }),
			TurnEnds({ expect: "continue: delegate-1 failed: oom" }),
		],
	},
	{
		name: "a child whose last provider call errored settles errored even when it exits with an error code",
		role: "root",
		acts: [
			runs,
			delegate,
			Answer({ terminal: "t1", text: "a", stopReason: "error", end: exit(1) }),
			TurnEnds({ expect: "continue: delegate-1 failed: errored: 429 rate limit" }),
		],
	},
	{
		name: "a child aborted mid-answer settles failed, even if it exits cleanly",
		role: "root",
		acts: [
			runs,
			delegate,
			Answer({ terminal: "t1", text: "half", stopReason: "aborted", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 failed: exited" }),
		],
	},
	{
		name: "a child killed by SIGKILL settles failed: oom, even with an assistant text in its session",
		role: "root",
		acts: [
			runs,
			delegate,
			TurnEnds({ expect: "idle: delegate-1" }),
			idles,
			Answer({ terminal: "t1", text: "half an answer", end: killed(9) }),
			Wakes({ expect: ["delegate-1 failed: oom"] }),
		],
	},
	{
		name: "a delegate's staged files and slice are gone once it settles, however it ends",
		role: "root",
		acts: [
			runs,
			delegate,
			delegate,
			delegate,
			Leftovers({
				expect: ["t1.brief.json", "t1.message", "t2.brief.json", "t2.message", "t3.brief.json", "t3.message"],
			}),
			Act.Slices({ expect: ["delegate-1", "delegate-2", "delegate-3"] }),
			Answer({ terminal: "t1", text: "a", end: exit(0) }),
			Answer({ terminal: "t2", text: "half", end: killed(9) }),
			Cancel({ refs: ["delegate-3"], expect: "delegate-3 failed: cancelled by your cancel call" }),
			Leftovers({ expect: ["t1.answer.md", "t2.answer.md"] }),
			TurnEnds({ expect: "continue: delegate-1 done: a; delegate-2 failed: oom" }),
		],
	},
	{
		name: "a root that shuts down before its work settles leaves no staged files",
		role: "root",
		acts: [
			runs,
			delegate,
			delegate,
			Answer({ terminal: "t1", text: "a", end: exit(0) }),
			Hook({ event: "parent dies" }),
			Leftovers({ expect: ["t1.answer.md"] }),
		],
	},
	{
		name: "a task message and instructions longer than one argv word still start their delegate",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", messageKiB: 200, instructionsKiB: 200 }),
			Answer({ terminal: "t1", text: "a", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: a" }),
		],
	},
];

test.each(rows)("$name", (row) => Effect.runPromise(runRow(row)));

const parentEnv = inheritedEnv({
	PATH: "/bin",
	HC_TERMINAL_ID: "t9",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_ROLE: "owner",
	PI_OWNED_WORK_SLICE: "pi-ow-test-delegate1",
});

const brief = {
	name: "Review the retry cap, again!",
	message: "Do it.",
	model: { provider: "a", id: "b" },
	goal: "Cap the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

interface Launched {
	readonly role: ChildRole;
	readonly level: number;
	readonly thinking: Option.Option<string>;
	readonly readOnly: boolean;
	readonly allowPublish?: true;
}

const delegateLaunch = ({ role, level, thinking, readOnly, allowPublish }: Launched) =>
	Effect.flatMap(PiCli, (pi) =>
		launch(pi)({
			brief:
				role === "owner"
					? { ...brief, role, thinking, readOnly, ownerRules: Option.none(), design: Design.cases.Yours.make({}) }
					: { ...brief, role, thinking, readOnly, allowPublish: allowPublish === true },
			level,
			childSession: { id: "launched", cwd: sessionRoot, dir: `${sessionRoot}/delegates` },
			passEnv: parentEnv,
		}),
	);

const plumbing = ({ name, argv, env }: Pick<RunSpec, "name" | "argv" | "env">) => {
	const shownAs: string = name;
	const flags = Arr.zip(argv, Arr.drop(argv, 1));

	const valuesOf = (flag: string) =>
		Arr.map(
			Arr.filter(flags, ([word]) => word === flag),
			([, value]) => value,
		);

	return {
		name: shownAs,
		argv: Arr.take(argv, 4),
		tools: valuesOf("--tools"),
		excluded: valuesOf("--exclude-tools"),
		thinking: valuesOf("--thinking"),
		env,
	};
};

const piServe = {
	...StartRequest.Serve({ name: "say hi", command: "pi --print hi", ready: Option.none() }),
	startTime: "10:00:00",
};

const launchRows = [
	{
		name: "a level-2 owner starts at OOM score adjustment 333 with codemode, its thinking level and its role",
		spec: delegateLaunch({ role: "owner", level: 2, thinking: Option.some("high"), readOnly: false }),
		expect: {
			name: "review-the-retry-cap-again",
			argv: ["choom", "-n", "333", "--"],
			tools: ["+codemode"],
			excluded: [],
			thinking: ["high"],
			env: { PATH: "/bin", PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner" },
		},
	},
	{
		name: "a read-only leaf at level 4 starts at the kernel's highest OOM score adjustment, 1000, without the edit and write tools, and keeps codemode",
		spec: delegateLaunch({ role: "leaf", level: 4, thinking: Option.none(), readOnly: true }),
		expect: {
			name: "review-the-retry-cap-again",
			argv: ["choom", "-n", "1000", "--"],
			tools: ["+codemode"],
			excluded: ["edit,write"],
			thinking: [],
			env: { PATH: "/bin", PI_OWNED_WORK_LEVEL: "4", PI_OWNED_WORK_ROLE: "leaf" },
		},
	},
	{
		name: "a leaf whose brief allows publishing starts with PI_OWNED_WORK_PUBLISH set, for the git and gh shims on its PATH",
		spec: delegateLaunch({ role: "leaf", level: 2, thinking: Option.none(), readOnly: false, allowPublish: true }),
		expect: {
			name: "review-the-retry-cap-again",
			argv: ["choom", "-n", "333", "--"],
			tools: ["+codemode"],
			excluded: [],
			thinking: [],
			env: { PATH: "/bin", PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_PUBLISH: "1" },
		},
	},
	{
		name: "an owner at the last level starts at OOM score adjustment 667, and with no thinking level passes none",
		spec: delegateLaunch({ role: "owner", level: 3, thinking: Option.none(), readOnly: false }),
		expect: {
			name: "review-the-retry-cap-again",
			argv: ["choom", "-n", "667", "--"],
			tools: ["+codemode"],
			excluded: [],
			thinking: [],
			env: { PATH: "/bin", PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_ROLE: "owner" },
		},
	},
	{
		name: "a serve or watch runs as a leaf at the last level, so a pi it starts has no delegate tool, and is named by its name",
		spec: Effect.succeed(
			commandSpec({ cwd: "/", passEnv: parentEnv, allowPublish: true })(WorkRef("serve-1"), piServe),
		),
		expect: {
			name: "say-hi",
			argv: ["choom", "-n", "667", "--"],
			tools: [],
			excluded: [],
			thinking: [],
			env: { PATH: "/bin", PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_PUBLISH: "1" },
		},
	},
];

test.each(launchRows)("$name", (row) =>
	Effect.runPromise(
		Effect.map(row.spec, (spec) => {
			expect(plumbing(spec)).toEqual(row.expect);
		}).pipe(Effect.provide(node)),
	),
);

const piOnAntigravity = ["pi", "--provider", "antigravity", "--model", "antigravity/gemini-4-neon"];

const agyEnv = (session: string, agent: "pi-leaf" | "pi-read-only", publish: Record<string, string> = {}) => ({
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_ROLE: "leaf",
	...publish,
	PI_OWNED_WORK_BRIEF: `${sessionRoot}/delegates/${session}.brief.json`,
	PI_OWNED_WORK_AGY_AGENT: agent,
	PI_OWNED_WORK_AGY_LOG: `${sessionRoot}/delegates/${session}.agy.log`,
});

const verdict = "The retry cap holds.\n\nVERDICT: PASS";

const agyRows: ReadonlyArray<Row> = [
	{
		name: "an antigravity leaf starts as a child pi on the antigravity provider as the pi-leaf agent, with its staged brief and an agy log beside its child session, and its answer is its pi session's last reply",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", onAntigravity: true }),
			AgyLaunched({
				terminal: "t1",
				expect: (sessionIdOf) => ({ pi: piOnAntigravity, env: agyEnv(sessionIdOf("t1"), "pi-leaf") }),
			}),
			Answer({ terminal: "t1", text: "ok", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: ok" }),
		],
	},
	{
		name: "a reviews leaf on antigravity starts as the pi-read-only agent, and its VERDICT line records a verdict on the antigravity model",
		role: "root",
		acts: [
			runs,
			Start({
				kind: "delegate",
				name: "verifier",
				onAntigravity: true,
				verifies: { review: { repo: "o/r", number: 9, head: "h9", patchId: "p" } },
			}),
			AgyLaunched({
				terminal: "t1",
				expect: (sessionIdOf) => ({ pi: piOnAntigravity, env: agyEnv(sessionIdOf("t1"), "pi-read-only") }),
			}),
			Answer({ terminal: "t1", text: verdict, end: exit(0) }),
			TurnEnds({ expect: `continue: delegate-1 done: ${verdict}` }),
			AnswerFiles({ expect: [verdict] }),
			VerdictRecords({
				pr: 9,
				expect: (sessionIdOf) => [
					{
						repo: "o/r",
						number: 9,
						head: "h9",
						patchId: "p",
						result: "pass",
						verifier: { name: "verifier", session: sessionIdOf("t1"), model: "antigravity/gemini-4-neon" },
						answer: `${sessionRoot}/delegates/${sessionIdOf("t1")}.answer.md`,
					},
				],
			}),
			Leftovers({ expect: ["t1.answer.md"] }),
		],
	},
	{
		name: "a read-only leaf on antigravity starts as the pi-read-only agent, and a leaf allowed to publish starts as pi-leaf and gets PI_OWNED_WORK_PUBLISH",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", onAntigravity: true, readOnly: true }),
			Start({ kind: "delegate", onAntigravity: true, allowPublish: true }),
			AgyLaunched({
				terminal: "t1",
				expect: (sessionIdOf) => ({ pi: piOnAntigravity, env: agyEnv(sessionIdOf("t1"), "pi-read-only") }),
			}),
			AgyLaunched({
				terminal: "t2",
				expect: (sessionIdOf) => ({
					pi: piOnAntigravity,
					env: agyEnv(sessionIdOf("t2"), "pi-leaf", { PI_OWNED_WORK_PUBLISH: "1" }),
				}),
			}),
			Answer({ terminal: "t1", text: "read", end: exit(0) }),
			Answer({ terminal: "t2", text: "pushed", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: read; delegate-2 done: pushed" }),
		],
	},
	{
		name: "a continued antigravity leaf starts again under the same child session, with the same agy agent and log",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "scout", onAntigravity: true }),
			Answer({ terminal: "t1", text: "ok", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-1 done: ok" }),
			Start({ kind: "delegate", continues: "delegate-1", message: "Also check the docs." }),
			AgyLaunched({
				terminal: "t2",
				expect: (sessionIdOf) => ({ pi: piOnAntigravity, env: agyEnv(sessionIdOf("t1"), "pi-leaf") }),
			}),
			Answer({ terminal: "t2", text: "checked", end: exit(0) }),
			TurnEnds({ expect: "continue: delegate-2 done: checked" }),
		],
	},
];

test.each(agyRows)("$name", (row) => Effect.runPromise(runRow(row)));

const cleanup = Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet());

afterAll(() => Effect.runPromise(cleanup));
