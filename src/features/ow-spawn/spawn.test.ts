import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { passthrough } from "#src/client/child-process/index.ts";
import { Gh, GhError } from "#src/client/github/index.ts";
import { answerFileOf, ChildReply, piCliLayer, PiSessions, type SessionAddress } from "#src/client/pi/index.ts";
import { ClaudeUsage, ClaudeUsageError } from "#src/client/providers/index.ts";
import { recordVerdict, type VerdictRecord, verdictsOf } from "#src/features/pr/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { Models } from "./models.ts";
import { owSpawn } from "./spawn.ts";

const scratch = scratchFolder("ow-spawn");

const luna = getBuiltinModel("openai", "gpt-6-luna");

const models = Layer.succeed(Models, {
	getAll: () => [luna],
	getApiKeyForProvider: (provider) => Promise.resolve(`key of ${provider}`),
	hasConfiguredAuth: () => true,
});

const pinned = { repo: "o/r", number: 7, head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", patchId: "6499691" };

const noPullRequest = (pr: string) =>
	Effect.fail(GhError.make({ args: ["gh", "pr", "view", pr], why: "no pull requests found" }));

const gh = Layer.succeed(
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

const noMeters = Layer.mock(ClaudeUsage)({ plan: () => unread, probe: () => unread });

type Reply = (session: SessionAddress) => Option.Option<ChildReply>;

const answering =
	(text: string): Reply =>
	(session) =>
		Option.some(ChildReply.Answered({ text, file: answerFileOf(session) }));

const silent: Reply = () => Option.none();

const failing: Reply = () => Option.some(ChildReply.Errored({ why: "529 overloaded" }));

const sessionsReplying = (reply: Reply) =>
	Layer.mock(PiSessions)({
		readAnswer: (session) => Effect.succeed(reply(session)),
		readAgyAnswer: (session) =>
			Effect.succeed(Option.getOrElse(reply(session), () => ChildReply.Errored({ why: "agy printed no result" }))),
	});

const usagePayload =
	'{"conversation_id":"","status":"SUCCESS","response":"","command":{"name":"usage","data":{"groups":[]}}}';

const record = (file: string) => `printf '%s\\n' "$@" > ${file}`;

const delegatesIn = (world: string) => `${world}/home/.local/state/pi-agent/delegates`;

const verdictsIn = (world: string) => `${world}/home/.local/state/pi-agent/verdicts`;

const childScript = (world: string, exit: number) =>
	Arr.join(
		[
			record(`${world}/child.argv`),
			`env > ${world}/child.env`,
			`pwd > ${world}/child.cwd`,
			`ps -o pgid= -p "$$" > ${world}/child.group`,
			`ls ${delegatesIn(world)} > ${world}/child.staged`,
			`exit ${String(exit)}`,
		],
		"; ",
	);

const fakeOf = (world: string, childExit: number, { command, args }: ChildProcess.StandardCommand) => {
	switch (command) {
		case "agy": {
			return Option.some(`case "$1" in usage) printf '%s' '${usagePayload}' ;; esac`);
		}

		case "systemctl": {
			return Option.some(`${record(`${world}/systemctl.$2`)}; test "$2" != is-active`);
		}

		case "systemd-run": {
			return Option.some(
				Arr.contains(args, "--scope") ? childScript(world, childExit) : record(`${world}/watcher.argv`),
			);
		}

		default: {
			return Option.none();
		}
	}
};

const faked = (world: string, childExit: number, command: ChildProcess.Command) => {
	if (!ChildProcess.isStandardCommand(command)) {
		return command;
	}

	return Option.match(fakeOf(world, childExit, command), {
		onNone: () => command,
		onSome: (script) => ChildProcess.make("sh", ["-c", script, command.command, ...command.args], command.options),
	});
};

const system = (world: string, childExit: number) =>
	Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		Effect.map(ChildProcessSpawner.ChildProcessSpawner, (real) =>
			ChildProcessSpawner.make((command) => real.spawn(faked(world, childExit, command))),
		),
	);

const Asked = Schema.fromJsonString(
	Schema.Struct({ method: Schema.String, params: Schema.Record(Schema.String, Schema.Json) }),
);

const fakeHc = (path: string, name: string) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const lines: Array<string> = [];

			const server = Bun.listen({
				unix: path,
				socket: {
					data: (socket, chunk) => {
						lines.push(Str.trimEnd(chunk.toString()));
						socket.write(`{"result":{"address":"t5","name":${name}}}\n`);
					},
				},
			});

			return { server, lines };
		}),
		({ server }) =>
			Effect.sync(() => {
				server.stop(true);
			}),
	);

const linesOf = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.readFileString(file).pipe(
			Effect.map((text) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty)),
			Effect.orElseSucceed((): Array<string> => []),
		),
	);

const variable = (line: string) => {
	const [name, ...value] = Str.split(line, "=");

	return [name, Arr.join(value, "=")] as const;
};

const variablesOf = (file: string) => Effect.map(linesOf(file), (lines) => Rec.fromEntries(Arr.map(lines, variable)));

interface Run {
	readonly world: string;
	readonly argv: ReadonlyArray<string>;
	readonly childExit?: number;
	readonly reply?: Reply;
	readonly terminalName?: string;
	readonly prompt?: string;
	readonly env?: Readonly<Record<string, string>>;
	readonly earlier?: ReadonlyArray<VerdictRecord>;
}

const worldOf = (name: string) => `${scratch}/${name}`;

const leaked = { PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_PUBLISH: "1" };

const observed = Effect.fn("observed")(function* (world: string, asked: ReadonlyArray<string>) {
	const fs = yield* FileSystem.FileSystem;
	const stagedDuring = yield* linesOf(`${world}/child.staged`);
	const session = Str.replace(/\..*$/u, "")(stagedDuring[0] ?? "");

	return {
		world,
		session,
		answer: `${delegatesIn(world)}/${session}.answer.md`,
		asked: yield* Effect.forEach(asked, (line) => Schema.decodeEffect(Asked)(line)),
		childArgv: yield* linesOf(`${world}/child.argv`),
		childEnv: yield* variablesOf(`${world}/child.env`),
		childCwd: yield* linesOf(`${world}/child.cwd`),
		childGroup: yield* linesOf(`${world}/child.group`),
		ownGroup: yield* linesOf(`${world}/own.group`),
		stagedDuring,
		promptEnv: yield* variablesOf(`${world}/prompt.env`),
		watcher: yield* linesOf(`${world}/watcher.argv`),
		stopped: yield* linesOf(`${world}/systemctl.stop`),
		left: yield* Effect.orElseSucceed(fs.readDirectory(delegatesIn(world)), (): Array<string> => []),
		records: yield* verdictsOf(verdictsIn(world))(pinned),
	};
});

const spawnedIn = Effect.fn("spawnedIn")(function* ({
	world: name,
	argv,
	terminalName = '"verify-7"',
	prompt = "echo 'You are a leaf.'",
	env = { HC_TERMINAL_ID: "t5" },
	earlier = [],
}: Run) {
	const fs = yield* FileSystem.FileSystem;
	const world = worldOf(name);

	yield* fs.makeDirectory(`${world}/bin`, { recursive: true });
	yield* fs.makeDirectory(`${world}/home`, { recursive: true });
	yield* fs.writeFileString(`${world}/bin/agy-prompt`, `#!/bin/sh\nenv > ${world}/prompt.env\n${prompt}\n`);
	yield* fs.chmod(`${world}/bin/agy-prompt`, 0o755);
	yield* Effect.forEach(earlier, recordVerdict(verdictsIn(world)));
	yield* passthrough({ binary: "sh", args: ["-c", `ps -o pgid= -p ${String(process.pid)} > ${world}/own.group`] });

	const hc = yield* fakeHc(`${world}/hc.sock`, terminalName);

	const report = yield* owSpawn({
		argv,
		env: { ...leaked, HOME: `${world}/home`, PATH: Bun.env["PATH"], HC_TERMINAL_SOCKET: `${world}/hc.sock`, ...env },
		cwd: world,
		binDir: `${world}/bin`,
		pid: 4242,
	});

	return { report, ...(yield* observed(world, hc.lines)) };
});

type Spawned = Effect.Success<ReturnType<typeof spawnedIn>>;

const spawned = (run: Run, check: (got: Spawned) => void) => {
	const services = Layer.mergeAll(
		models,
		gh,
		noMeters,
		sessionsReplying(run.reply ?? answering("done")),
		piCliLayer(["/extensions/owned-work/index.ts"]),
		briefSourcesLayer,
		system(worldOf(run.world), run.childExit ?? 0),
	);

	return spawnedIn(run).pipe(
		Effect.map(check),
		Effect.scoped,
		Effect.provide(Layer.provideMerge(services, NodeServices.layer)),
		Effect.runPromise,
	);
};

const leaf = ["--role", "leaf", "--model", "openai/gpt-6-luna", "--goal", "Cap the retries."];

const only = (env: Readonly<Record<string, string>>, names: ReadonlyArray<string>) =>
	Rec.filter(env, (_value, name) => Arr.contains(names, name));

const programOf = (childArgv: ReadonlyArray<string>) => Arr.dropWhile(childArgv, (word) => word !== "choom");

const terminalMarks = ["HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SESSION", "HOME", "PI_PROGRAM_STATUS"];

test("a pi leaf runs in ow-spawn's own terminal, one level below a root, in a slice tied to ow-spawn's pid", () =>
	spawned(
		{
			world: "leaf",
			argv: [...leaf, "--message", "Create hello.txt.", "--group", "retry cap"],
			env: { HC_TERMINAL_ID: "t5", HC_SESSION: "live" },
		},
		(got) => {
			const unit = got.childEnv["PI_OWNED_WORK_SLICE"] ?? "";
			const slice = Str.replace(/-delegate1$/u, "")(unit);
			const agentKey = Str.takeRight(slice, 8);

			expect({
				report: got.report,
				asked: got.asked,
				child: Arr.take(programOf(got.childArgv), 7),
				scope: Arr.filter(got.childArgv, (word) => /^--(?:slice|unit)=/u.test(word)),
				message: Arr.last(got.childArgv),
				childCwd: got.childCwd,
				childGroup: got.childGroup,
				work: only(got.childEnv, ["PI_OWNED_WORK_LEVEL", "PI_OWNED_WORK_ROLE", "PI_OWNED_WORK_PUBLISH"]),
				terminal: only(got.childEnv, terminalMarks),
				firstOnPath: Arr.head(Str.split(got.childEnv["PATH"] ?? "", ":")),
				stagedDuring: got.stagedDuring,
				left: got.left,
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
								"ow.ref": "delegate-1",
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
				left: [],
				watcher: ["--", "tail", "--pid=4242", "-f", "/dev/null"],
				watched: [`--unit=${slice}`],
				stopped: ["--user", "stop", "--no-block", `${slice}.service`],
			});
			expect(unit).toMatch(/^pi-ow-.+-delegate1$/u);
		},
	));

test("a leaf allowed to publish gets the publish mark, which no other child inherits", () =>
	spawned({ world: "publish", argv: [...leaf, "--message", "Push it.", "--allow-publish"] }, (got) => {
		expect(only(got.childEnv, ["PI_OWNED_WORK_PUBLISH"])).toEqual({ PI_OWNED_WORK_PUBLISH: "1" });
	}));

const failures = [
	{
		name: "its child exits non-zero",
		world: "exit-2",
		childExit: 2,
		reply: answering("done"),
		why: "exited: exit code 2",
	},
	{ name: "its child leaves no answer", world: "silent", childExit: 0, reply: silent, why: "exited: exit code 0" },
	{
		name: "its child's last call ended on a provider error",
		world: "provider-error",
		childExit: 0,
		reply: failing,
		why: "errored: 529 overloaded",
	},
];

test.each(failures)("ow-spawn says why, ends on an errored line and exits 1 when $name", ({ why, ...run }) =>
	spawned({ argv: [...leaf, "--message", "Do it."], ...run }, (got) => {
		expect(got.report).toEqual({
			lines: [`ow-spawn: ${why}`, `ow-spawn: errored answer=${got.answer}`],
			exitCode: 1,
		});
	}),
);

const reviewing = [...leaf, "--message", "Review it.", "--reviews", "7"];

const verdictFile = (world: string, session: string) => `${verdictsIn(world)}/o/r/7/${pinned.head}.${session}.json`;

const verdicts: ReadonlyArray<Pick<VerdictRecord, "result"> & { readonly name: string; readonly text: string }> = [
	{ name: "a pass", text: "It holds.\n\nVERDICT: PASS", result: "pass" },
	{ name: "a pass with notes", text: "VERDICT: PASS+NOTES", result: "pass+notes" },
	{ name: "no verdict line", text: "I ran out of time.", result: "incomplete" },
];

test.each(verdicts)("a --reviews answer with $name leaves the verdict record its last line names", ({ text, result }) =>
	spawned({ world: `review-${result}`, argv: reviewing, reply: answering(text) }, (got) => {
		const file = verdictFile(got.world, got.session);

		expect({ report: got.report, records: got.records }).toEqual({
			report: { lines: [`ow-spawn: answered answer=${got.answer} verdict=${result} ${file}`], exitCode: 0 },
			records: [
				{
					...pinned,
					result,
					verifier: { name: "verify-7", session: got.session, model: "openai/gpt-6-luna" },
					answer: got.answer,
				},
			],
		});
	}),
);

const earlierFail: VerdictRecord = {
	...pinned,
	head: "0ld",
	result: "fail",
	verifier: { name: "verify-7", session: "earlier", model: "openai/gpt-6-luna" },
	answer: "/earlier.answer.md",
};

const secondFail = { world: "review-fail", argv: reviewing, reply: answering("VERDICT: FAIL"), earlier: [earlierFail] };

test("a second failed review of one pull request says so above the last line", () =>
	spawned(secondFail, (got) => {
		expect(got.report).toEqual({
			lines: [
				`This is the second failed review of o/r#7. Run interrogate on head ${pinned.head} before a third serial review.`,
				`ow-spawn: answered answer=${got.answer} verdict=fail ${verdictFile(got.world, got.session)}`,
			],
			exitCode: 0,
		});
	}));

const erroredReview = { world: "review-errored", argv: reviewing, childExit: 1, reply: answering("VERDICT: PASS") };

test("a review whose child errored leaves no verdict record", () =>
	spawned(erroredReview, (got) => {
		expect({ exitCode: got.report.exitCode, records: got.records }).toEqual({ exitCode: 1, records: [] });
	}));

const onAgy = ["--role", "leaf", "--model", "review", "--goal", "Cap the retries.", "--message", "Review it."];

const agyMarks = [
	"PI_HARNESS_AGY",
	"PI_OWNED_WORK_BRIEF",
	"PI_OWNED_WORK_ROLE",
	"PI_OWNED_WORK_LEVEL",
	"HC_TERMINAL_ID",
];

test("an agy leaf gets the harness mark and its staged brief, and agy-prompt runs first in that same env", () =>
	spawned({ world: "agy", argv: onAgy }, (got) => {
		const marks = {
			PI_HARNESS_AGY: "1",
			PI_OWNED_WORK_BRIEF: `${delegatesIn(got.world)}/${got.session}.brief.json`,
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
		}).toEqual({
			report: { lines: [`ow-spawn: answered answer=${got.answer}`], exitCode: 0 },
			child: marks,
			prompt: marks,
			promptSlice: got.childEnv["PI_OWNED_WORK_SLICE"],
			stagedDuring: [`${got.session}.brief.json`, `${got.session}.message`],
			program: Option.some("bash"),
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

const badFlag = { world: "bad-flag", argv: [...leaf, "--message", "Do it.", "--timeout", "60"] };

test("a flag ow-spawn does not take prints the usage above the reason, and asks hc nothing", () =>
	spawned(badFlag, (got) => {
		const [usage = "", ...rest] = got.report.lines;

		expect({ usage: Str.takeLeft(usage, 44), rest, exitCode: got.report.exitCode, asked: got.asked }).toEqual({
			usage: "usage: hc run --bg --name <name> -- ow-spawn",
			rest: ["ow-spawn: not started: --timeout is not a flag"],
			exitCode: 1,
			asked: [],
		});
	}));
