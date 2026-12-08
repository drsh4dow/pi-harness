import { afterAll, expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { Design, PiCli } from "#src/client/pi/index.ts";
import type { RunSpec } from "#src/client/terminals/index.ts";
import { type ChildRole, inheritedEnv, launch } from "#src/features/owned-work/child.ts";
import { StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { Act, type Row, runRow } from "./ledger.fixture.ts";
import { commandSpec } from "./ledger.ts";
import { agentBin, exit, killed, node, sessionRoot } from "./world.fixture.ts";

const { Hook, Start, Answer, Cancel, TurnEnds, Wakes, Leftovers, End, Delivered } = Act;

const { AgyRuns, AgyCalled, AnswerFiles, VerdictRecords } = Act;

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

const captured = (name: "ok" | "cont") =>
	Effect.promise(() => Bun.file(`${import.meta.dirname}/../../../client/agy/fixtures/${name}.jsonl`).text());

const conversation = "a8303fdc-556a-490f-8865-6f46887f0896";

const linesOf = (stream: string) => Str.split(Str.trim(stream), "\n");

const okEndingIn = (result: string) =>
	Effect.map(captured("ok"), (stream) => Arr.join([...Arr.take(linesOf(stream), 2), result], "\n"));

const jsonString = Schema.encodeOption(Schema.fromJsonString(Schema.String));

const answered = (response: string) =>
	okEndingIn(
		`{"event":"result","result":{"conversation_id":"${conversation}","status":"SUCCESS","response":${Option.getOrElse(jsonString(response), () => "")}}}`,
	);

const agyArgs = ({
	agent,
	resumed = [],
	message,
}: {
	agent: "pi-leaf" | "pi-read-only";
	resumed?: ReadonlyArray<string>;
	message: string;
}) => [
	"--model",
	"gemini-4-neon-xhigh",
	"--agent",
	agent,
	"--add-dir",
	skillMask,
	...resumed,
	"--output-format",
	"stream-json",
	"-p",
	message,
];

const userSkills = ["tdd", "unslop"];

const withUserSkills = Act.Drive({
	run: (world) =>
		Effect.orDie(
			Effect.forEach(
				userSkills,
				(name) =>
					Effect.andThen(
						world.fs.makeDirectory(`${sessionRoot}/.agents/skills/${name}`, { recursive: true }),
						world.fs.writeFileString(
							`${sessionRoot}/.agents/skills/${name}/SKILL.md`,
							`---\nname: ${name}\n---\n`,
						),
					),
				{ discard: true },
			),
		),
});

const maskHoldsDisabledStubs = Act.Drive({
	run: (world) =>
		Effect.orDie(
			Effect.gen(function* () {
				const masked = `${skillMask}/.agents/skills`;
				const entries = yield* world.fs.readDirectory(masked);
				const names = Arr.sort(entries, Order.String);

				const stubs = yield* Effect.forEach(names, (name) =>
					Effect.map(world.fs.readFileString(`${masked}/${name}/SKILL.md`), (stub) => ({
						name,
						disabled: Str.includes("\ndisable-model-invocation: true\n")(stub),
					})),
				);

				expect(stubs).toEqual(Arr.map(userSkills, (name) => ({ name, disabled: true })));
			}),
		),
});

const leafEnv = (session: string, extra: ReadonlyArray<string> = []) => [
	`PI_OWNED_WORK_BRIEF=${sessionRoot}/delegates/${session}.brief.json`,
	"PI_OWNED_WORK_LEVEL=2",
	...extra,
	"PI_OWNED_WORK_ROLE=leaf",
	`PATH_FIRST=${agentBin}`,
];

const leafBrief = (extra = "") =>
	`{"role":"leaf","goal":"Cap the retries.","sharedDocuments":[],"instructions":"Review."${extra}}`;

const skillMask = `${sessionRoot}/.cache/pi-agent/agy/skill-mask`;

const verdict = "The retry cap holds.\n\nVERDICT: PASS";

const agyRows: ReadonlyArray<Row> = [
	{
		name: "an agy delegate runs agy with the skill mask added, which holds a disabled stub for each skill in the ~/.agents/skills of the HOME agy runs under",
		role: "root",
		acts: [
			withUserSkills,
			runs,
			Start({ kind: "delegate", onAgy: true }),
			AgyRuns({ terminal: "t1", stdout: answered("ok"), code: 0 }),
			AgyCalled({
				terminal: "t1",
				expect: (sessionIdOf) => ({
					prefix: ["choom", "-n", "333", "--"],
					args: agyArgs({ agent: "pi-leaf", message: "Review it." }),
					env: leafEnv(sessionIdOf("t1")),
					brief: leafBrief(),
				}),
			}),
			maskHoldsDisabledStubs,
			TurnEnds({ expect: "continue: delegate-1 done: ok" }),
		],
	},
	{
		name: "a reviews leaf on agy runs agy -p as the pi-read-only agent with the skill mask as its one other launch flag, in its choom prefix and slice, with its staged brief, and its VERDICT line records a verdict",
		role: "root",
		acts: [
			runs,
			Start({
				kind: "delegate",
				name: "verifier",
				onAgy: true,
				verifies: { review: { repo: "o/r", number: 9, head: "h9", patchId: "p" } },
			}),
			Act.Slices({ expect: ["delegate-1"] }),
			AgyRuns({ terminal: "t1", stdout: answered(verdict), code: 0 }),
			AgyCalled({
				terminal: "t1",
				expect: (sessionIdOf) => ({
					prefix: ["choom", "-n", "333", "--"],
					args: agyArgs({ agent: "pi-read-only", message: "Review it." }),
					env: leafEnv(sessionIdOf("t1")),
					brief: leafBrief(',"review":{"pr":"o/r#9","head":"h9"}'),
				}),
			}),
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
						verifier: { name: "verifier", session: sessionIdOf("t1"), model: "agy/gemini-4-neon-xhigh" },
						answer: `${sessionRoot}/delegates/${sessionIdOf("t1")}.answer.md`,
					},
				],
			}),
			Leftovers({ expect: ["t1.agy.json", "t1.answer.md"] }),
		],
	},
	{
		name: "a read-only leaf on agy runs as the pi-read-only agent, and a leaf allowed to publish runs as pi-leaf and gets PI_OWNED_WORK_PUBLISH",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", onAgy: true, readOnly: true }),
			Start({ kind: "delegate", onAgy: true, allowPublish: true }),
			AgyRuns({ terminal: "t1", stdout: answered("read"), code: 0 }),
			AgyRuns({ terminal: "t2", stdout: answered("pushed"), code: 0 }),
			AgyCalled({
				terminal: "t1",
				expect: (sessionIdOf) => ({
					prefix: ["choom", "-n", "333", "--"],
					args: agyArgs({ agent: "pi-read-only", message: "Review it." }),
					env: leafEnv(sessionIdOf("t1")),
					brief: leafBrief(),
				}),
			}),
			AgyCalled({
				terminal: "t2",
				expect: (sessionIdOf) => ({
					prefix: ["choom", "-n", "333", "--"],
					args: agyArgs({ agent: "pi-leaf", message: "Review it." }),
					env: leafEnv(sessionIdOf("t2"), ["PI_OWNED_WORK_PUBLISH=1"]),
					brief: leafBrief(',"allowPublish":true'),
				}),
			}),
			TurnEnds({ expect: "continue: delegate-1 done: read; delegate-2 done: pushed" }),
		],
	},
	{
		name: "an agy run that fails settles failed with agy's reason, even when agy exits 0",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", onAgy: true }),
			Start({ kind: "delegate", onAgy: true }),
			AgyRuns({
				terminal: "t1",
				stdout: okEndingIn(
					`{"event":"result","result":{"conversation_id":"${conversation}","status":"SUCCESS","response":"","denied_actions":[{"action":"command","display_name":"Bash"}]}}`,
				),
				code: 0,
			}),
			AgyRuns({ terminal: "t2", stdout: answered(" \n"), code: 0 }),
			TurnEnds({
				expect:
					"continue: delegate-1 failed: errored: agy denied Bash; delegate-2 failed: errored: agy ended with an empty response",
			}),
		],
	},
	{
		name: "an agy delegate that ended before agy wrote its output settles failed, naming the file it could not read",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "scout", onAgy: true }),
			End({ terminal: "t1", end: exit(0) }),
			Act.Drive({
				run: (world, perform) => {
					const output = `${sessionRoot}/delegates/${world.sessions.get("t1")?.id ?? ""}.agy.json`;

					return perform(
						TurnEnds({
							expect: `continue: delegate-1 failed: errored: cannot read agy's output ${output}: NotFound`,
						}),
					);
				},
			}),
		],
	},
	{
		name: "a continued agy delegate resumes the conversation its last run's init event named, under the same child session",
		role: "root",
		acts: [
			runs,
			Start({ kind: "delegate", name: "scout", onAgy: true }),
			AgyRuns({ terminal: "t1", stdout: captured("ok"), code: 0 }),
			TurnEnds({ expect: "continue: delegate-1 done: ok\n" }),
			Start({ kind: "delegate", continues: "delegate-1", message: "Also check the docs." }),
			AgyRuns({ terminal: "t2", stdout: captured("cont"), code: 0 }),
			AgyCalled({
				terminal: "t2",
				expect: (sessionIdOf) => ({
					prefix: ["choom", "-n", "333", "--"],
					args: agyArgs({
						agent: "pi-leaf",
						resumed: ["--conversation", conversation],
						message: "Also check the docs.",
					}),
					env: leafEnv(sessionIdOf("t1")),
					brief: leafBrief(),
				}),
			}),
			TurnEnds({ expect: "continue: delegate-2 done: ok\n" }),
			Delivered({
				expect: (sessionIdOf) =>
					Arr.map(["delegate-1", "delegate-2"], (ref) => ({
						ref,
						kind: "delegate",
						name: "scout",
						session: sessionIdOf("t1"),
						outcome: {
							status: "done",
							text: "ok\n",
							cut: false,
							answer: `${sessionRoot}/delegates/${sessionIdOf("t1")}.answer.md`,
						},
					})),
			}),
		],
	},
];

test.each(agyRows)("$name", (row) => Effect.runPromise(runRow(row)));

const cleanup = Effect.promise(() => Bun.$`rm -rf ${sessionRoot}`.quiet());

afterAll(() => Effect.runPromise(cleanup));
