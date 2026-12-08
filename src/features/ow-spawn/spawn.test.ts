import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import type { VerdictRecord } from "#src/features/pr/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { usage } from "./flags.ts";
import {
	answering,
	delegatesIn,
	pinned,
	providerError,
	type Run,
	servicesOf,
	spawnedIn,
	unloadable,
	verdictsIn,
} from "./world.fixture.ts";

const spawned = (run: Run, check: (got: Effect.Success<ReturnType<typeof spawnedIn>>) => void) =>
	spawnedIn(run).pipe(Effect.map(check), Effect.scoped, Effect.provide(servicesOf(run)), Effect.runPromise);

const leaf = ["--role", "leaf", "--model", "openai/gpt-6-luna", "--goal", "Cap the retries."];

const only = (env: Readonly<Record<string, string>>, names: ReadonlyArray<string>) =>
	Rec.filter(env, (_value, name) => Arr.contains(names, name));

const programOf = (childArgv: ReadonlyArray<string>) => Arr.dropWhile(childArgv, (word) => word !== "choom");

const terminalMarks = ["HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SESSION", "HOME", "PI_PROGRAM_STATUS"];

test("a pi leaf runs in ow-spawn's own terminal, labeled with its name, one level below a root, in a slice tied to ow-spawn's pid, and pi's reader keeps its answer", () =>
	spawned(
		{
			world: "leaf",
			argv: [...leaf, "--message", "Create hello.txt.", "--group", "retry cap"],
			env: { HC_TERMINAL_ID: "t5", HC_SESSION: "live" },
		},
		(got) => {
			const unit = got.childEnv["PI_OWNED_WORK_SLICE"] ?? "";
			const slice = Str.replace(/-verify7$/u, "")(unit);
			const agentKey = Str.takeRight(slice, 8);

			expect({
				report: got.report,
				asked: got.asked,
				child: Arr.take(programOf(got.childArgv), 7),
				scope: Arr.filter(got.childArgv, (word) => /^--(?:slice|unit)=/u.test(word)),
				message: Arr.last(got.childArgv),
				childCwd: got.childCwd,
				childGroup: got.childGroup,
				work: only(got.childEnv, [
					"PI_OWNED_WORK_LEVEL",
					"PI_OWNED_WORK_ROLE",
					"PI_OWNED_WORK_PUBLISH",
					"ANTIGRAVITY_AGENT",
					"ANTIGRAVITY_CONVERSATION_ID",
				]),
				terminal: only(got.childEnv, terminalMarks),
				firstOnPath: Arr.head(Str.split(got.childEnv["PATH"] ?? "", ":")),
				stagedDuring: got.stagedDuring,
				answerText: got.answerText,
				left: Arr.map(got.left, Str.replace(/^[^_]*_/u, "")),
				watcher: Arr.takeRight(got.watcher, 5),
				watched: Arr.filter(got.watcher, Str.startsWith("--unit=")),
				stopped: got.stopped,
			}).toEqual({
				report: { lines: [`ow-spawn: answered answer=${got.answer}`], exitCode: 0 },
				asked: [
					{ method: "terminal.get", params: { terminal: "t5" } },
					{
						method: "terminal.label",
						params: {
							terminal: "t5",
							labels: {
								"ow.kind": "delegate",
								"ow.group": "retry cap",
								"ow.group.name": "retry cap",
								"ow.agent": agentKey,
								"ow.ref": "verify-7",
							},
						},
					},
				],
				child: ["choom", "-n", "333", "--", "pi", "--provider", "openai"],
				scope: [`--slice=${unit}.slice`, `--unit=${unit}`],
				message: Option.some(`@${delegatesIn(got.world)}/${got.session}.message`),
				childCwd: [got.world],
				childGroup: got.ownGroup,
				work: { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf" },
				terminal: {
					HC_TERMINAL_ID: "t5",
					HC_TERMINAL_SOCKET: `${got.world}/hc.sock`,
					HC_SESSION: "live",
					PI_PROGRAM_STATUS: "0",
					HOME: `${got.world}/home`,
				},
				firstOnPath: Option.some(`${got.world}/bin`),
				stagedDuring: [`${got.session}.brief.json`, `${got.session}.message`],
				answerText: "done",
				left: [`${got.session}.answer.md`, `${got.session}.jsonl`],
				watcher: ["--", "tail", "--pid=4242", "-f", "/dev/null"],
				watched: [`--unit=${slice}`],
				stopped: ["--user", "stop", "--no-block", `${slice}.service`],
			});
			expect(unit).toMatch(/^pi-ow-.+-verify7$/u);
		},
	));

test("a leaf allowed to publish gets the publish mark, which no other child inherits", () =>
	spawned({ world: "publish", argv: [...leaf, "--message", "Push it.", "--allow-publish"] }, (got) => {
		expect(only(got.childEnv, ["PI_OWNED_WORK_PUBLISH"])).toEqual({ PI_OWNED_WORK_PUBLISH: "1" });
	}));

const failures = [
	{
		name: "its child answers, then exits non-zero",
		world: "exit-2",
		childExit: 2,
		why: "exited: exit code 2",
		answerFile: true,
	},
	{
		name: "its child leaves no answer",
		world: "silent",
		last: Option.none(),
		why: "exited: exit code 0",
		answerFile: false,
	},
	{
		name: "its child's last call ended on a provider error",
		world: "provider-error",
		last: providerError("529 overloaded"),
		why: "errored: 529 overloaded",
		answerFile: false,
	},
];

test.each(failures)(
	"ow-spawn says why, ends on an errored line that names no answer file, and exits 1 when $name",
	({ why, answerFile, ...run }) =>
		spawned({ argv: [...leaf, "--message", "Do it."], ...run }, (got) => {
			expect({ report: got.report, answerFile: Arr.contains(got.left, `${got.session}.answer.md`) }).toEqual({
				report: { lines: [`ow-spawn: ${why}`, "ow-spawn: errored"], exitCode: 1 },
				answerFile,
			});
		}),
);

const reviewing = [...leaf, "--message", "Review it.", "--reviews", "7"];

const verdictFile = (world: string, session: string) => `${verdictsIn(world)}/o/r/7/${pinned.head}.${session}.json`;

const earlierFail: VerdictRecord = {
	...pinned,
	head: "0ld",
	result: "fail",
	verifier: { name: "verify-7", session: "earlier", model: "openai/gpt-6-luna" },
	answer: "/earlier.answer.md",
};

const secondFail = { world: "review-fail", argv: reviewing, last: answering("VERDICT: FAIL"), earlier: [earlierFail] };

test("a second failed review of one pull request says so on an ow-spawn line above the last line", () =>
	spawned(secondFail, (got) => {
		expect(got.report).toEqual({
			lines: [
				`ow-spawn: This is the second failed review of o/r#7. Run interrogate on head ${pinned.head} before a third serial review.`,
				`ow-spawn: answered answer=${got.answer} verdict=fail ${verdictFile(got.world, got.session)}`,
			],
			exitCode: 0,
		});
	}));

const unrecorded = {
	world: "review-unrecorded",
	argv: reviewing,
	last: answering("VERDICT: PASS"),
	verdictsUnwritable: true,
};

test("a review whose verdict record cannot be written says why above a verdict=unrecorded last line, and exits 1", () =>
	spawned(unrecorded, (got) => {
		expect(got.report).toEqual({
			lines: [
				`ow-spawn: no verdict record at ${pinned.head}: BadResource: FileSystem.makeDirectory (${verdictsIn(got.world)}/o/r/7)`,
				`ow-spawn: answered answer=${got.answer} verdict=unrecorded`,
			],
			exitCode: 1,
		});
	}));

const erroredReview = { world: "review-errored", argv: reviewing, childExit: 1, last: answering("VERDICT: PASS") };

test("a review whose child errored leaves no verdict record", () =>
	spawned(erroredReview, (got) => {
		expect({ exitCode: got.report.exitCode, records: got.records }).toEqual({ exitCode: 1, records: [] });
	}));

const onAgy = ["--role", "leaf", "--model", "review", "--goal", "Cap the retries.", "--message", "Review it."];

const agyMarks = [
	"PI_OWNED_WORK_BRIEF",
	"PI_OWNED_WORK_AGY_AGENT",
	"PI_OWNED_WORK_AGY_LOG",
	"PI_OWNED_WORK_ROLE",
	"PI_OWNED_WORK_LEVEL",
	"HC_TERMINAL_ID",
];

const agyReview = {
	world: "agy-review",
	argv: [...onAgy, "--reviews", "7"],
	last: answering("The retries are capped.\n\nVERDICT: PASS"),
};

test("an agy reviewer runs as a child pi on antigravity after agy-prompt in its env, and its answer becomes the verdict record", () =>
	spawned(agyReview, (got) => {
		const marks = {
			PI_OWNED_WORK_BRIEF: `${delegatesIn(got.world)}/${got.session}.brief.json`,
			PI_OWNED_WORK_AGY_AGENT: "pi-read-only",
			PI_OWNED_WORK_AGY_LOG: `${delegatesIn(got.world)}/${got.session}.agy.log`,
			PI_OWNED_WORK_ROLE: "leaf",
			PI_OWNED_WORK_LEVEL: "2",
			HC_TERMINAL_ID: "t5",
		};

		expect({
			report: got.report,
			child: only(got.childEnv, agyMarks),
			prompt: only(got.promptEnv, agyMarks),
			promptSlice: got.promptEnv["PI_OWNED_WORK_SLICE"],
			stagedDuring: got.stagedDuring,
			program: Arr.get(programOf(got.childArgv), 4),
			model: Arr.take(
				Arr.dropWhile(got.childArgv, (word) => word !== "--provider"),
				4,
			),
			answerText: got.answerText,
			records: got.records,
		}).toEqual({
			report: {
				lines: [`ow-spawn: answered answer=${got.answer} verdict=pass ${verdictFile(got.world, got.session)}`],
				exitCode: 0,
			},
			child: marks,
			prompt: marks,
			promptSlice: got.childEnv["PI_OWNED_WORK_SLICE"],
			stagedDuring: [`${got.session}.brief.json`, `${got.session}.message`],
			program: Option.some("pi"),
			model: ["--provider", "antigravity", "--model", "antigravity/gemini-4-neon"],
			answerText: "The retries are capped.\n\nVERDICT: PASS",
			records: [
				{
					...pinned,
					result: "pass",
					verifier: { name: "verify-7", session: got.session, model: "antigravity/gemini-4-neon" },
					answer: got.answer,
				},
			],
		});
	}));

const brokenPrompts = [
	{ name: "prints nothing", world: "prompt-empty", prompt: "true", why: "it printed nothing" },
	{ name: "fails", world: "prompt-failed", prompt: "echo 'no role' >&2; exit 1", why: "no role" },
];

test.each(brokenPrompts)("an agy leaf is not started when agy-prompt $name", ({ world, prompt, why }) =>
	spawned({ world, argv: onAgy, prompt }, (got) => {
		expect({ report: got.report, childArgv: got.childArgv, left: got.left, stopped: got.stopped.length }).toEqual({
			report: { lines: [`ow-spawn: not started: agy-prompt gave the agy child no prompt: ${why}`], exitCode: 1 },
			childArgv: [],
			left: [],
			stopped: 4,
		});
	}),
);

test("an agy leaf is not started while a global rule file holds text, and ow-spawn names the file and its bytes", () =>
	spawned({ world: "agy-rule-text", argv: onAgy, globalRule: "Always answer in French.\n" }, (got) => {
		const rule = `${got.world}/home/.gemini/config/AGENTS.md (25 bytes)`;

		expect({ report: got.report, childArgv: got.childArgv }).toEqual({
			report: {
				lines: [
					`ow-spawn: not started: model antigravity/gemini-4-neon, which the alias review names, runs on agy, which could not start its delegate: agy loads global rule files into every session: delete or empty ${rule}, or name another model`,
				],
				exitCode: 1,
			},
			childArgv: [],
		});
	}));

const hcRun = "`hc run --bg --name <name> --`";

const unstarted = [
	{
		name: "HC_TERMINAL_ID is unset",
		world: "no-terminal",
		argv: [...leaf, "--message", "Do it."],
		env: {},
		why: `HC_TERMINAL_ID is unset: start ow-spawn in a terminal of its own, with ${hcRun}`,
	},
	{
		name: "its terminal has no name",
		world: "no-name",
		argv: [...leaf, "--message", "Do it."],
		terminalName: "null",
		why: `terminal t5 has no name: start it with ${hcRun}`,
	},
	{
		name: "the model is not one the registry holds",
		world: "no-model",
		argv: ["--role", "leaf", "--model", "openai/gpt-0", "--goal", "Cap the retries.", "--message", "Do it."],
		why: "model openai/gpt-0 is not in the model registry",
	},
	{
		name: "pi's model registry does not load",
		world: "no-registry",
		argv: [...leaf, "--message", "Do it."],
		models: unloadable("EACCES: permission denied"),
		why: "pi's model registry did not load: Error: EACCES: permission denied",
	},
];

test.each(unstarted)("ow-spawn starts nothing and exits 1 when $name", ({ why, ...run }) =>
	spawned(run, (got) => {
		expect({ report: got.report, childArgv: got.childArgv, watcher: got.watcher, left: got.left }).toEqual({
			report: { lines: [`ow-spawn: not started: ${why}`], exitCode: 1 },
			childArgv: [],
			watcher: [],
			left: [],
		});
	}),
);

const dotenvWorkspace = scratchFolder("ow-spawn-dotenv");

test("ow-spawn reads no workspace .env, so a HC_TERMINAL_ID set only there leaves it unstarted", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			yield* Effect.promise(() => Bun.write(`${dotenvWorkspace}/.env`, "HC_TERMINAL_ID=t5\n"));

			const run = Bun.spawn([`${import.meta.dirname}/../../../agent/bin/ow-spawn`, ...leaf, "--message", "Do it."], {
				cwd: dotenvWorkspace,
				env: { PATH: Bun.env["PATH"] ?? "", HOME: `${dotenvWorkspace}/home`, XDG_RUNTIME_DIR: dotenvWorkspace },
				stdout: "pipe",
				stderr: "ignore",
			});

			const got = yield* Effect.all({
				code: Effect.promise(() => run.exited),
				stdout: Effect.promise(() => new Response(run.stdout).text()),
			});

			expect(got).toEqual({
				code: 1,
				stdout: `ow-spawn: not started: HC_TERMINAL_ID is unset: start ow-spawn in a terminal of its own, with ${hcRun}\n`,
			});
		}),
	));

const helpAsked = [
	{ name: "--help", world: "help", argv: ["--help"] },
	{ name: "-h", world: "help-short", argv: ["-h"] },
	{ name: "--help after other flags", world: "help-after-flags", argv: [...leaf, "--help"] },
];

test.each(helpAsked)(
	"ow-spawn $name prints the usage, exits 0 and starts nothing, even outside an hc terminal",
	(run) =>
		spawned({ ...run, env: {}, models: unloadable("EACCES: permission denied") }, (got) => {
			expect({ report: got.report, asked: got.asked, childArgv: got.childArgv, left: got.left }).toEqual({
				report: { lines: [usage], exitCode: 0 },
				asked: [],
				childArgv: [],
				left: [],
			});
		}),
);

const badFlag = {
	world: "bad-flag",
	argv: [...leaf, "--message", "Do it.", "--timeout", "60"],
	models: unloadable("EACCES: permission denied"),
};

test("a flag ow-spawn does not take prints the usage above the reason before pi's model registry loads, and asks hc nothing", () =>
	spawned(badFlag, (got) => {
		expect({ report: got.report, asked: got.asked }).toEqual({
			report: { lines: [usage, "ow-spawn: not started: --timeout is not a flag"], exitCode: 1 },
			asked: [],
		});
	}));
