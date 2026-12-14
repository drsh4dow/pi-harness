import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { fakeHc, labelRequests, scratchFolder } from "#devtools/testing/index.ts";
import { type HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "#src/client/agy/index.ts";
import { stageAgyContext } from "#src/client/pi/index.ts";
import { ContextLabel, type Loaded } from "#src/features/loaded/index.ts";
import { agySkillEnv } from "#src/features/prompt/index.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";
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

const guides = {
	"principles/type-system-discipline.md": `---\nwhen: Writing typed code.\n---\n\n${bodyOf("type-system-discipline")}\n`,
	"principles/model-the-domain.md": `---\nwhen: Naming a data shape.\n---\n\n${bodyOf("model-the-domain")}\n`,
	"skills/typescript-best-practices/SKILL.md": `---\nname: typescript-best-practices\ndescription: Editing a .ts file.\n---\n\n${bodyOf("typescript-best-practices")}\n`,
	"skills/writing-good-commits/SKILL.md": `---\nname: writing-good-commits\ndescription: Committing.\n---\n\n${bodyOf("writing-good-commits")}\n`,
	"playbooks/code-simplification.md": `---\nwhen: Before a commit.\n---\n\n${bodyOf("code-simplification")}\n`,
};

const agentFiles = {
	...guides,
	"SYSTEM.md": "You operate inside the harness.\n",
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

const worldOf = Effect.fn("worldOf")(function* (name: string, readOnly = false) {
	const root = `${scratch}/${name}`;
	const agentDir = `${root}/agent`;
	const brief = `${root}/sessions/w1.delegate-1.brief.json`;

	yield* Effect.forEach(Rec.toEntries(agentFiles), ([file, text]) => writeFile(`${agentDir}/${file}`, text));
	yield* writeFile(
		brief,
		`{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":${String(readOnly)},"instructions":"Use the retry profile."}`,
	);
	yield* stageAgyContext(brief, {
		cwd: `${root}/work`,
		shared: agentFiles["SYSTEM.md"],
		contextFiles: [{ path: `${root}/work/AGENTS.md`, content: "Build with make." }],
		appendSystemPrompt: "",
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
	{ level: "2", readOnly: false, delegates: true },
	{ level: "3", readOnly: false, delegates: false },
	{ level: "2", readOnly: true, delegates: false },
])(
	"SessionStart injects one worker prompt with the project, profile and ow tools for level $level, read-only $readOnly",
	({ level, readOnly, delegates }) =>
		runTest(
			Effect.gen(function* () {
				const world = yield* worldOf(`start-${level}-${String(readOnly)}`, readOnly);

				const answer = yield* workerOf(world, {
					PI_OWNED_WORK_LEVEL: level,
					PI_OWNED_WORK_AGY_AGENT: readOnly ? "pi-read-only" : "pi-worker",
				}).start;

				const { injectSteps = [] } = yield* decodeStart(answer);

				const prompt = Arr.join(
					Arr.map(injectSteps, ({ systemMessage }) => systemMessage.systemMessage),
					"\n",
				);

				const wanted = [
					"You operate inside the harness.",
					"Build with make.",
					"Use the retry profile.",
					"run_command",
					"ow cancel",
					"ow watch",
					"ow wait",
				];

				const unwanted = [
					"--role",
					"--goal",
					"--design",
					"--state",
					"Your steps file:",
					recordedPayloads.SessionStart.lastUserInput,
				];

				expect({
					steps: injectSteps.length,
					missing: Arr.filter(wanted, (text) => !Str.includes(text)(prompt)),
					unexpected: Arr.filter(unwanted, (text) => Str.includes(text)(prompt)),
					delegates: Str.includes("ow delegate")(prompt),
				}).toEqual({ steps: 1, missing: [], unexpected: [], delegates });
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

test("SessionStart injects an agy root's prompt, with SYSTEM.md, no role block, and ow in place of pi's owned-work tools", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-root");
			const skills = yield* agySkillEnv(`${world.root}/work`, []);
			const answer = yield* rootOf(world, skills).start;
			const { injectSteps = [] } = yield* decodeStart(answer);

			const prompt = Arr.join(
				Arr.map(injectSteps, ({ systemMessage }) => systemMessage.systemMessage),
				"\n",
			);

			expect({
				steps: injectSteps.length,
				system: Str.includes(agentFiles["SYSTEM.md"])(prompt),
				ow: Str.includes("ow cancel")(prompt),
				delegates: Str.includes("ow delegate")(prompt),
				role: Str.includes("<role>")(prompt),
			}).toEqual({ steps: 1, system: true, ow: true, delegates: true, role: false });
		}),
	));

test("SessionStart injects nothing for an agy root when resolved skills are missing or for another cwd", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-root-mismatch");
			const wrongCwd = yield* agySkillEnv(`${world.root}/other`, []);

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

test("PostToolUse labels the terminal with the guides in context, web skills included, the tool result included, and only on success", () =>
	runTest(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* worldOf("post");
			const socket = `${scratch}/post.sock`;
			const lines = yield* fakeHc({ socket, reply: '{"result":{"address":"t1"}}' });
			const session = workerOf(world, { HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: socket });
			const guide = `${world.agentDir}/principles/model-the-domain.md`;
			const read = { name: "read_file", args: { Path: guide } };
			const guideRead = numbered(guides["principles/model-the-domain.md"]);
			const webFolder = yield* Effect.fromOption(Arr.head(webSkillPaths));
			const webSkill = `${webFolder}/web-docs/SKILL.md`;
			const webSkillText = yield* fs.readFileString(webSkill);
			const webSkillRead = numbered(webSkillText);

			const answers = yield* Effect.all([
				session.post(commandOf("echo hello"), "hello"),
				session.post(read, guideRead),
				session.failed(read, "no such file"),
				session.post({ name: "read_file", args: { Path: webSkill } }, webSkillRead),
			]);

			const requests = yield* labelRequests(lines);
			const targets = Arr.dedupe(Arr.map(requests, ({ method, params }) => `${method} ${params.terminal}`));

			const contexts = yield* Effect.forEach(
				Arr.getSomes(Arr.map(requests, ({ params }) => Rec.get(params.labels, "pi.context"))),
				(text) => decodeContext(text),
			);

			const available = { skill: 5, principle: 2, playbook: 1 };

			const loaded: Loaded = {
				kind: "principle",
				name: "model-the-domain",
				path: guide,
				state: "full",
				by: "agent",
			};

			const webLoaded: Loaded = { kind: "skill", name: "web-docs", path: webSkill, state: "full", by: "agent" };

			expect({ answers, targets }).toEqual({ answers: ["{}", "{}", "{}", "{}"], targets: ["terminal.label t1"] });
			expect(contexts).toEqual([
				{ loaded: [], available },
				{ loaded: [loaded], available },
				{ loaded: [webLoaded], available },
			]);
		}).pipe(Effect.scoped),
	));

test("PostToolUse answers without a label when the session has no hc terminal or its socket is gone", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("post-no-hc");
			const read = { name: "read_file", args: { Path: `${world.agentDir}/principles/model-the-domain.md` } };

			const answers = yield* Effect.all([
				workerOf(world).post(read, "text"),
				workerOf(world, { HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: `${scratch}/missing.sock` }).post(read, "text"),
			]);

			expect(answers).toEqual(["{}", "{}"]);
		}),
	));
