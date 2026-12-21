import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import { fakeHc, labelRequests, scratchFolder } from "#devtools/testing/index.ts";
import { type HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "#src/client/agy/index.ts";
import { stageAgyContext } from "#src/client/pi/index.ts";
import { ContextLabel, type Loaded } from "#src/features/loaded/index.ts";
import { agySkillEnv, preambleOf } from "#src/features/prompt/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const scratch = scratchFolder("agy-hooks");

const runTest = <Value, Failure>(effect: Effect.Effect<Value, Failure, NodeServices.NodeServices>): Promise<Value> =>
	effect.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const numbered = (text: string) =>
	Arr.join(
		Arr.map(Str.split(text, "\n"), (line, at) => `${String(at + 1)}: ${line}`),
		"\n",
	);

const bodyOf = (name: string) =>
	Arr.join(
		Arr.makeBy(5, (line) => `Rule ${String(line)} of the ${name} guide, long enough to mark it.`),
		"\n",
	);

const agentFiles = {
	"skills/tdd/SKILL.md": `---\nname: tdd\ndescription: Fixing a bug.\n---\n\n${bodyOf("tdd")}\n`,
	"SYSTEM.md": "You operate inside the harness.\n",
	"primary.md": "Primary only.",
	"worker.md": "Worker only.",
};

interface World {
	readonly root: string;
	readonly agentDir: string;
	readonly cache: string;
	readonly transcript: string;
	readonly brief: string;
}

const parentOf = Str.replace(/\/[^/]+$/u, "");

const writeFile = Effect.fn("writeFile")(function* (path: string, text: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.makeDirectory(parentOf(path), { recursive: true });
	yield* fs.writeFileString(path, text);
});

const worldOf = Effect.fn("worldOf")(function* (name: string, restricted = false, level: 2 | 3 = 2) {
	const root = `${scratch}/${name}`;
	const readOnly = Boolean(restricted);
	const agentDir = `${root}/agent`;
	const brief = `${root}/sessions/w1.delegate-1.brief.json`;

	yield* Effect.forEach(Rec.toEntries(agentFiles), ([file, text]) => writeFile(`${agentDir}/${file}`, text));
	yield* writeFile(
		brief,
		`{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":${String(readOnly)},"instructions":"Use the retry profile."}`,
	);
	yield* stageAgyContext(brief, {
		cwd: `${root}/work`,
		brief,
		role: "worker",
		level,
		readOnly,
		preamble: yield* preambleOf(agentDir, { role: "worker", level, readOnly }),
		section: "Worker skills.",
		skillRefs: [],
	});

	const world: World = {
		root,
		agentDir,
		cache: `${root}/cache`,
		transcript: `${root}/brain/.system_generated/logs/transcript_full.jsonl`,
		brief,
	};

	return world;
});

type Env = Readonly<Record<string, string>>;

const workerEnvOf = (world: World) => ({
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "pi-ow-test",
	PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-43.sock",
	PI_OWNED_WORK_AGY_AGENT: "pi-worker",
	PI_OWNED_WORK_AGY_LOG: `${world.root}/sessions/w1.agy.log`,
	PI_OWNED_WORK_BRIEF: world.brief,
});

type ToolCall = Omit<PreToolUseInput["toolCall"], "id">;

const sessionOf = (world: World, env: Env) => {
	const answer = (payload: typeof HookInput.Type) =>
		Effect.flatMap(encode(payload), (stdin) =>
			agyHook({ stdin, env: { HOME: "/home/u", XDG_CACHE_HOME: world.cache, ...env }, agentDir: world.agentDir }),
		);

	const at = { cwd: `${world.root}/work`, transcriptPath: world.transcript };

	const post = (call: ToolCall, result: string): PostToolUseInput => ({
		...recordedPayloads.PostToolUse.run_command,
		hookEventName: "PostToolUse",
		...at,
		toolCall: { id: "call_1", ...call },
		result,
	});

	return {
		start: answer({ ...recordedPayloads.SessionStart, hookEventName: "SessionStart", ...at }),
		pre: (call: ToolCall) =>
			answer({
				...recordedPayloads.PreToolUse.edit_file,
				hookEventName: "PreToolUse",
				...at,
				toolCall: { id: "call_1", ...call },
			}),
		post: (call: ToolCall, result: string) => answer(post(call, result)),
		failed: (call: ToolCall, error: string) => answer({ ...post(call, ""), error }),
		answer,
	};
};

const workerOf = (world: World, env: Env = {}) => sessionOf(world, { ...workerEnvOf(world), ...env });

const rootEnv = { PI_OWNED_WORK_ROLE: "root", PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-42.sock" };

const rootOf = (world: World, env: Env = {}) => sessionOf(world, { ...rootEnv, ...env });

const editOf = (path: string): ToolCall => ({ name: "edit_file", args: { Path: path, Target: "a", Replacement: "b" } });

const multiEditOf = (path: string): ToolCall => ({
	name: "edit_file",
	args: {
		Path: path,
		Edits: [
			{ Target: "a", Replacement: "b" },
			{ Target: "c", Replacement: "d" },
		],
	},
});

const commandOf = (command: string): ToolCall => ({
	name: "run_command",
	args: { CommandLine: command, WaitMsBeforeAsync: 5000 },
});

const allowed = '{"decision":"allow"}';

const recordedPre = Arr.map(Rec.values(recordedPayloads.PreToolUse), (payload) => ({
	...payload,
	hookEventName: "PreToolUse" as const,
}));

const notASession = '{"decision":"deny","reason":"agy-hook: invalid ACP session.';

test("every recorded PreToolUse payload is denied when the env names neither a root nor a worker", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("invalid");
			const { PI_OWNED_WORK_AGY_LOG: _log, ...noLog } = workerEnvOf(world);

			const envs: ReadonlyArray<Env> = [
				{},
				{ PI_OWNED_WORK_ROLE: "worker" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_ROLE: "leaf" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_SOCK: " " },
				{ ...workerEnvOf(world), PI_OWNED_WORK_BRIEF: "" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_SLICE: "" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_LEVEL: "4" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_ROLE: "owner" },
				{ ...workerEnvOf(world), PI_OWNED_WORK_AGY_AGENT: "pi-root" },
				{ ...rootEnv, PI_OWNED_WORK_ROLE: "Root" },
				{ PI_OWNED_WORK_ROLE: "root" },
				{ ...rootEnv, PI_OWNED_WORK_SOCK: "" },
				{ ...rootEnv, PI_OWNED_WORK_SOCK: "   " },
				{ ...rootEnv, PI_OWNED_WORK_LEVEL: "2" },
				{ PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "worker" },
				noLog,
			];

			const answers = yield* Effect.forEach(envs, (env) =>
				Effect.forEach(recordedPre, sessionOf(world, env).answer),
			);

			expect(Arr.filter(Arr.flatten(answers), (answer) => !Str.startsWith(notASession)(answer))).toEqual([]);
		}),
	));

test("every recorded PreToolUse payload is allowed for an ACP worker", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("recorded");
			const answers = yield* Effect.forEach(recordedPre, workerOf(world).answer);

			expect(answers).toEqual(Arr.map(recordedPre, () => allowed));
		}),
	));

test("a worker's check commands run through agent/bin/check, niced, and other commands are allowed with no overwrite", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("checks");
			const bin = `'${world.agentDir}/bin/check'`;
			const run = (command: string) => workerOf(world).pre(commandOf(command));

			const answers = yield* Effect.all({
				test: run("bun test"),
				check: run("bun run check"),
				status: run("git status"),
			});

			const expected = yield* Effect.all({
				test: encode({ decision: "allow", overwrite: { CommandLine: `${bin} --nice -- bun test` } }),
				check: encode({ decision: "allow", overwrite: { CommandLine: `${bin} --nice -- bun run check` } }),
			});

			expect(answers).toEqual({ ...expected, status: allowed });
		}),
	));

test("a tool call the hook does not translate is allowed for a worker", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("untranslated");
			const answer = yield* workerOf(world).pre({ name: "search_web", args: { query: "git commit" } });

			expect(answer).toBe(allowed);
		}),
	));

const writeOf = (path: string): ToolCall => ({ name: "write_file", args: { Path: path, Content: "x" } });

test.each(["root", "2", "3"])(
	"at %s, agy can edit repo files, state and its brain folder and commit locally",
	(level) =>
		runTest(
			Effect.gen(function* () {
				const world = yield* worldOf(`direct-${level}`);
				const brain = recordedPayloads.SessionStart.artifactDirectoryPath;
				const session = level === "root" ? rootOf(world) : workerOf(world, { PI_OWNED_WORK_LEVEL: level });

				const answers = yield* Effect.all({
					write: session.pre(writeOf("/home/u/work/notes.txt")),
					ts: session.pre(editOf("/home/u/work/src/a.ts")),
					multi: session.pre(multiEditOf("../README.md")),
					state: session.pre(writeOf("~/.local/state/pi-agent/repo/work/STATE.md")),
					brain: session.pre(writeOf(`${brain}/plan.md`)),
					commit: session.pre(commandOf("git commit -m x")),
				});

				expect(answers).toEqual({
					write: allowed,
					ts: allowed,
					multi: allowed,
					state: allowed,
					brain: allowed,
					commit: allowed,
				});
			}),
		),
);

test("an agy root's check commands run through agent/bin/check, not niced, as a pi root's do", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-checks");
			const answer = yield* rootOf(world).pre(commandOf("bun run check"));

			const expected = yield* encode({
				decision: "allow",
				overwrite: { CommandLine: `'${world.agentDir}/bin/check' -- bun run check` },
			});

			expect(answer).toBe(expected);
		}),
	));

const decodeStart = Schema.decodeEffect(Schema.fromJsonString(HookOutput.SessionStart));

test.each([
	{ level: "2", readOnly: false },
	{ level: "3", readOnly: false },
	{ level: "3", readOnly: true },
	{ level: "2", readOnly: true },
])(
	"SessionStart injects the staged worker prompt and tools for level $level, read-only $readOnly",
	({ level, readOnly }) =>
		runTest(
			Effect.gen(function* () {
				const world = yield* worldOf(`start-${level}-${String(readOnly)}`, readOnly, level === "2" ? 2 : 3);

				const answer = yield* workerOf(world, {
					PI_OWNED_WORK_LEVEL: level,
					PI_OWNED_WORK_AGY_AGENT: readOnly ? "pi-read-only" : "pi-worker",
				}).start;

				const { injectSteps = [] } = yield* decodeStart(answer);

				expect(injectSteps).toHaveLength(1);

				const prompt = injectSteps[0]?.systemMessage.systemMessage;

				expect(prompt).toContain("You operate inside the harness.");
				expect(prompt).toContain("You are a worker.");
				expect(prompt).toContain("Worker only.");
				expect(prompt).not.toContain("Primary only.");
				expect(Str.includes("This assignment is read-only. Edit nothing.")(prompt ?? "")).toBe(readOnly);
				expect(Str.includes("<delegate>")(prompt ?? "")).toBe(level === "2" && !readOnly);
				expect(Str.includes("<editing>")(prompt ?? "")).toBe(!readOnly);
				expect(prompt).toContain("ow watch");
				expect(prompt).toEndWith("<skills>\nWorker skills.\n</skills>");
				expect(prompt).not.toContain("Use the retry profile.");
				expect(prompt).not.toContain("ow select_work");
			}),
		),
);

test("SessionStart refuses a writable worker agent for a read-only brief", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("mismatched-agent", true);

			const answer = yield* workerOf(world).start;

			expect(answer).toBe("{}");
		}),
	));

test("SessionStart injects personal instructions and ow tools once for an agy root", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-root");
			const skills = yield* agySkillEnv(world.agentDir, { cwd: `${world.root}/work`, skills: [] });
			const answer = yield* rootOf(world, skills).start;
			const { injectSteps = [] } = yield* decodeStart(answer);

			expect(injectSteps).toHaveLength(1);

			const prompt = injectSteps[0]?.systemMessage.systemMessage;

			expect(prompt).toContain("You operate inside the harness.");
			expect(prompt).toContain("ow watch");
			expect(prompt).toContain("ow select_work");
			expect(prompt).toContain("Primary only.");
			expect(prompt).not.toContain("Worker only.");
		}),
	));

test("SessionStart injects nothing for an agy root when resolved skills are missing or for another cwd", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-root-mismatch");
			const wrongCwd = yield* agySkillEnv(world.agentDir, { cwd: `${world.root}/other`, skills: [] });

			const missing = yield* rootOf(world).start;
			const mismatched = yield* rootOf(world, wrongCwd).start;

			expect({ missing, mismatched }).toEqual({ missing: "{}", mismatched: "{}" });
		}),
	));

test("SessionStart injects nothing when the brief file is missing", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-no-brief");
			const answer = yield* workerOf(world, { PI_OWNED_WORK_BRIEF: `${world.root}/gone.brief.json` }).start;

			expect(answer).toBe("{}");
		}),
	));

const decodeContext = Schema.decodeEffect(Schema.fromJsonString(ContextLabel));

test("PostToolUse labels user, project and web skills and agent guides, ignoring retired folders", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("post");
			const socket = `${scratch}/post.sock`;
			const lines = yield* fakeHc({ socket, reply: '{"result":{"address":"t1"}}' });
			const session = workerOf(world, { HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: socket });
			const project = `${world.root}/work/.pi/skills/verify/SKILL.md`;
			const prior = bodyOf("verify");
			const principle = `${world.agentDir}/principles/prove-it-works.md`;
			const playbook = `${world.agentDir}/playbooks/verify.md`;
			const userInput = yield* encode({ type: "USER_INPUT", content: prior });
			const proofBody = bodyOf("prove-it-works");
			const playbookBody = bodyOf("verify playbook");
			const readPrinciple = yield* encode({ type: "GENERIC", content: numbered(proofBody) });

			yield* writeFile(project, prior);
			yield* writeFile(principle, proofBody);
			yield* writeFile(playbook, playbookBody);
			yield* writeFile(world.transcript, `${userInput}\n${readPrinciple}`);
			yield* writeFile(`${world.agentDir}/pstack/principles/retired.md`, bodyOf("retired"));
			yield* writeFile(`${world.agentDir}/pstack/playbooks/verify.md`, prior);

			const skill = `${world.agentDir}/skills/tdd/SKILL.md`;
			const read = { name: "read_file", args: { Path: skill } };
			const skillRead = numbered(agentFiles["skills/tdd/SKILL.md"]);
			const webSkill = `${world.agentDir}/skills/agent-browser/SKILL.md`;
			const webSkillText = bodyOf("agent-browser");
			const webSkillRead = numbered(webSkillText);

			yield* writeFile(webSkill, webSkillText);

			const answers = yield* Effect.all([
				session.post(commandOf("echo hello"), bodyOf("retired")),
				session.post({ name: "read_file", args: { Path: playbook } }, numbered(playbookBody)),
				session.post(read, skillRead),
				session.failed(read, "no such file"),
				session.post({ name: "read_file", args: { Path: webSkill } }, webSkillRead),
			]);

			const requests = yield* labelRequests(lines);
			const targets = Arr.dedupe(Arr.map(requests, ({ method, params }) => `${method} ${params.terminal}`));

			const contexts = yield* Effect.forEach(
				Arr.getSomes(Arr.map(requests, ({ params }) => Rec.get(params.labels, "pi.context"))),
				(text) => decodeContext(text),
			);

			const available = { skill: 3, principle: 1, playbook: 1 };
			const user: Loaded = { kind: "skill", name: "verify", path: project, state: "full", by: "person" };

			const proof: Loaded = {
				kind: "principle",
				name: "prove-it-works",
				path: principle,
				state: "full",
				by: "agent",
			};

			const verify: Loaded = { kind: "playbook", name: "verify", path: playbook, state: "full", by: "agent" };
			const loaded: Loaded = { kind: "skill", name: "tdd", path: skill, state: "full", by: "agent" };

			const webLoaded: Loaded = { kind: "skill", name: "agent-browser", path: webSkill, state: "full", by: "agent" };

			expect({ answers, targets }).toEqual({
				answers: ["{}", "{}", "{}", "{}", "{}"],
				targets: ["terminal.label t1"],
			});
			expect(contexts).toEqual([
				{ loaded: [user, proof], available },
				{ loaded: [user, proof, verify], available },
				{ loaded: [user, proof, loaded], available },
				{ loaded: [user, proof, webLoaded], available },
			]);
		}).pipe(Effect.scoped),
	));

test("PostToolUse skips work outside hc and gives publication 250 ms even after a slow transcript read", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("post-no-hc");
			const fs = yield* FileSystem.FileSystem;
			const clock = yield* TestClock.make();

			const slow: FileSystem.FileSystem = {
				...fs,
				readFileString: (path, encoding) =>
					path === world.transcript ? Effect.as(clock.adjust("1 second"), "") : fs.readFileString(path, encoding),
			};

			const post = (env: Env) =>
				workerOf(world, env)
					.post(commandOf("pwd"), world.root)
					.pipe(Effect.provideService(FileSystem.FileSystem, slow), Effect.provideService(Clock.Clock, clock));

			const skipped = yield* post({});

			expect(skipped).toBe("{}");
			expect(clock.currentTimeMillisUnsafe()).toBe(0);

			const missing = post({ HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: `${scratch}/missing.sock` });
			const fiber = yield* Effect.forkChild(missing);

			yield* Effect.sync(() => clock.stateUnsafe().sleeps.length > 0).pipe(eventually("5 seconds"));
			yield* clock.adjust("249 millis");

			expect(fiber.pollUnsafe()).toBeUndefined();

			yield* clock.adjust("1 millis");

			const answer = yield* Fiber.join(fiber).pipe(Effect.timeout("5 seconds"));

			expect(answer).toBe("{}");
			expect(clock.currentTimeMillisUnsafe()).toBe(1250);
		}).pipe(Effect.scoped),
	));
