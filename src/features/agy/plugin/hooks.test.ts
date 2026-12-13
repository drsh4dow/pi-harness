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
import { ContextLabel, type Loaded } from "#src/features/loaded/index.ts";
import { publishRefusal, refusalOf } from "#src/features/orchestrator-guard/index.ts";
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
	"playbooks/code-simplification.md": `---\nwhen: Before a commit.\nfor: [root, owner]\n---\n\n${bodyOf("code-simplification")}\n`,
};

type GuideFile = keyof typeof guides;

const agentFiles = {
	...guides,
	"SYSTEM.md": "You operate inside the harness.\n",
	"roles/leaf.md": "<role>\nYou are a leaf on one bounded task.\n</role>",
	"roles/root.md": "<role>\nYou are the root at the human's terminal.\n</role>",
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

const worldOf = Effect.fn("worldOf")(function* (name: string) {
	const root = `${scratch}/${name}`;
	const agentDir = `${root}/agent`;
	const brief = `${root}/sessions/leaf-1.brief.json`;

	yield* Effect.forEach(Rec.toEntries(agentFiles), ([file, text]) => writeFile(`${agentDir}/${file}`, text));
	yield* writeFile(brief, '{"role":"leaf","goal":"Cap the retries.","facts":"Build with make."}');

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

const leafEnvOf = (world: World) => ({
	PI_OWNED_WORK_ROLE: "leaf",
	PI_OWNED_WORK_AGY_AGENT: "pi-leaf",
	PI_OWNED_WORK_AGY_LOG: `${world.root}/leaf-1.agy.log`,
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
		pre: (call: ToolCall, conversationId = recordedPayloads.SessionStart.conversationId) =>
			answer({
				...recordedPayloads.PreToolUse.edit_file,
				hookEventName: "PreToolUse",
				...at,
				conversationId,
				toolCall: { id: "call_1", ...call },
			}),
		post: (call: ToolCall, result: string) => answer(post(call, result)),
		failed: (call: ToolCall, error: string) => answer({ ...post(call, ""), error }),
		answer,
	};
};

const leafOf = (world: World, env: Env = {}) => sessionOf(world, { ...leafEnvOf(world), ...env });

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

const denial = (reason: string) => encode({ decision: "deny", reason });

const allowed = '{"decision":"allow"}';

const heldBack = '{"decision":"deny","reason":"The harness held this call back once';

const recordedPre = Arr.map(Rec.values(recordedPayloads.PreToolUse), (payload) => ({
	...payload,
	hookEventName: "PreToolUse" as const,
}));

const notASession =
	'{"decision":"deny","reason":"agy-hook: this agy session is neither a pi harness agy root nor an ACP owner or leaf';

test("every recorded PreToolUse payload is denied when the env names neither an agy root nor an ACP owner or leaf", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("not-a-leaf");
			const { PI_OWNED_WORK_AGY_LOG: _log, ...noLog } = leafEnvOf(world);

			const envs: ReadonlyArray<Env> = [
				{},
				{ PI_OWNED_WORK_ROLE: "leaf" },
				{ ...leafEnvOf(world), PI_OWNED_WORK_ROLE: "owner" },
				{ ...leafEnvOf(world), PI_OWNED_WORK_AGY_AGENT: "pi-root" },
				{ ...rootEnv, PI_OWNED_WORK_ROLE: "Root" },
				{ PI_OWNED_WORK_ROLE: "root" },
				{ ...rootEnv, PI_OWNED_WORK_SOCK: "" },
				{ ...rootEnv, PI_OWNED_WORK_SOCK: "   " },
				{ ...rootEnv, PI_OWNED_WORK_LEVEL: "2" },
				{ PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner" },
				noLog,
			];

			const answers = yield* Effect.forEach(envs, (env) =>
				Effect.forEach(recordedPre, sessionOf(world, env).answer),
			);

			expect(Arr.filter(Arr.flatten(answers), (answer) => !Str.startsWith(notASession)(answer))).toEqual([]);
		}),
	));

test("every recorded PreToolUse payload is allowed for an ACP leaf when no guide event fires", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("recorded");
			const answers = yield* Effect.forEach(recordedPre, leafOf(world).answer);

			expect(answers).toEqual(Arr.map(recordedPre, () => allowed));
		}),
	));

test("a leaf's publishing command is refused unless PI_OWNED_WORK_PUBLISH is 1, and then the guide gate holds it for the leaf's guides", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("publish");
			const commit = commandOf("git commit -m x");
			const refused = yield* denial(publishRefusal);

			const answers = yield* Effect.all({
				plain: leafOf(world).pre(commit),
				zero: leafOf(world, { PI_OWNED_WORK_PUBLISH: "0" }).pre(commit),
				push: leafOf(world).pre(commandOf("cd repo && git push origin HEAD")),
				merge: leafOf(world).pre(commandOf("gh pr merge 12")),
			});

			const first = yield* leafOf(world, { PI_OWNED_WORK_PUBLISH: "1" }).pre(commit);
			const again = yield* leafOf(world, { PI_OWNED_WORK_PUBLISH: "1" }).pre(commit);

			expect(answers).toEqual({ plain: refused, zero: refused, push: refused, merge: refused });
			expect({
				first: Str.startsWith(heldBack)(first),
				named: Arr.map(["writing-good-commits", "code-simplification"], (name) => Str.includes(name)(first)),
				again,
			}).toEqual({ first: true, named: [true, false], again: allowed });
		}),
	));

const guideNamed = (world: World, file: GuideFile) => {
	const name = Str.replaceAll(/^(?:principles|skills)\/|(?:\/SKILL)?\.md$/gu, "")(file);

	return `${name} (${world.agentDir}/${file})`;
};

const readRow = (text: string) => encode({ type: "GENERIC", content: `Showing lines 1-9 of 9\n${numbered(text)}` });

const transcriptHolding = Effect.fn("transcriptHolding")(function* (world: World, files: ReadonlyArray<GuideFile>) {
	const rows = yield* Effect.forEach(files, (file) => readRow(guides[file]));

	yield* writeFile(world.transcript, `${Arr.join(rows, "\n")}\n`);
});

const tsGuides: ReadonlyArray<GuideFile> = [
	"skills/typescript-best-practices/SKILL.md",
	"principles/type-system-discipline.md",
	"principles/model-the-domain.md",
];

test.each([
	{ edits: "single", call: editOf("/tmp/agy-hooks/a.ts") },
	{ edits: "multi", call: multiEditOf("/tmp/agy-hooks/a.ts") },
])(
	"a leaf's unguided $edits-edit of a .ts file is held back once per conversation, naming its guides",
	({ edits, call }) =>
		runTest(
			Effect.gen(function* () {
				const world = yield* worldOf(`gate-ts-${edits}`);
				const session = leafOf(world);
				const first = yield* session.pre(call);
				const second = yield* session.pre(call);
				const otherConversation = yield* session.pre(call, "another-conversation");
				const unnamed = Arr.filter(tsGuides, (file) => !Str.includes(guideNamed(world, file))(first));

				expect(first).toStartWith(heldBack);
				expect(otherConversation).toStartWith(heldBack);
				expect({ unnamed, second }).toEqual({ unnamed: [], second: allowed });
			}),
		),
);

test("a .ts edit passes the gate once agy's transcript shows its guides read, and names only the unread ones before", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("gate-ts-read");
			const partly = yield* worldOf("gate-ts-partly");
			const edit = editOf("/tmp/agy-hooks/a.ts");

			yield* transcriptHolding(world, tsGuides);
			yield* transcriptHolding(partly, Arr.take(tsGuides, 2));

			const read = yield* leafOf(world).pre(edit);
			const partial = yield* leafOf(partly).pre(edit);
			const named = Arr.map(tsGuides, (file) => Str.includes(guideNamed(partly, file))(partial));

			expect({ read, named }).toEqual({ read: allowed, named: [false, false, true] });
		}),
	));

test("a leaf's check commands run through agent/bin/check, niced, and other commands are allowed with no overwrite", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("checks");
			const bin = `'${world.agentDir}/bin/check'`;
			const run = (command: string) => leafOf(world).pre(commandOf(command));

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

test("a tool call the hook does not translate is allowed for a leaf", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("untranslated");
			const answer = yield* leafOf(world).pre({ name: "search_web", args: { query: "git commit" } });

			expect(answer).toBe(allowed);
		}),
	));

const writeOf = (path: string): ToolCall => ({ name: "write_file", args: { Path: path, Content: "x" } });

test("an agy root's write or edit outside its own state is refused with the pi root's text, before the guide gate", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-guard");
			const root = rootOf(world);

			const answers = yield* Effect.all({
				write: root.pre(writeOf("/home/u/work/notes.txt")),
				ts: root.pre(editOf("/home/u/work/src/a.ts")),
				multi: root.pre(multiEditOf("../README.md")),
			});

			const expected = yield* Effect.all({
				write: denial(refusalOf({ tool: "write", path: "/home/u/work/notes.txt" })),
				ts: denial(refusalOf({ tool: "edit", path: "/home/u/work/src/a.ts" })),
				multi: denial(refusalOf({ tool: "edit", path: "../README.md" })),
			});

			expect(answers).toEqual(expected);
		}),
	));

test("an agy root writes its state folders and agy's brain folder, which agy names as the session folder", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-state");
			const brain = recordedPayloads.SessionStart.artifactDirectoryPath;
			const root = rootOf(world);

			const answers = yield* Effect.all([
				root.pre(writeOf("~/.local/state/pi-agent/repo/work/STATE.md")),
				root.pre(editOf("/home/u/.local/state/pi-agent/repo/work/decisions.tsv")),
				root.pre(writeOf(`${brain}/plan.md`)),
			]);

			expect(answers).toEqual([allowed, allowed, allowed]);
		}),
	));

test("an agy root may commit, and the guide gate holds its first commit for the guides that fit a root", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("root-commit");
			const commit = commandOf("git commit -m x");
			const first = yield* rootOf(world).pre(commit);
			const again = yield* rootOf(world).pre(commit);

			expect({
				first: Str.startsWith(heldBack)(first),
				named: Arr.map(["writing-good-commits", "code-simplification"], (name) => Str.includes(name)(first)),
				again,
			}).toEqual({ first: true, named: [true, true], again: allowed });
		}),
	));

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

test("SessionStart injects the leaf prompt with its role file, its brief and agy's tool names as one system message", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start");
			const answer = yield* leafOf(world).start;
			const { injectSteps = [] } = yield* decodeStart(answer);

			const prompt = Arr.join(
				Arr.map(injectSteps, ({ systemMessage }) => systemMessage.systemMessage),
				"\n",
			);

			const held = [
				"You operate inside the harness.",
				"You are a leaf on one bounded task.",
				"The user's goal: Cap the retries.",
				"<project-facts>\nBuild with make.\n</project-facts>",
				"- `bash` is `run_command`",
			];

			expect({
				steps: injectSteps.length,
				missing: Arr.filter(held, (text) => !Str.includes(text)(prompt)),
			}).toEqual({
				steps: 1,
				missing: [],
			});
		}),
	));

test("SessionStart injects an agy root's prompt, with its role and ow in place of pi's owned-work tools", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-root");
			const answer = yield* rootOf(world).start;
			const { injectSteps = [] } = yield* decodeStart(answer);

			const prompt = Arr.join(
				Arr.map(injectSteps, ({ systemMessage }) => systemMessage.systemMessage),
				"\n",
			);

			expect({
				steps: injectSteps.length,
				root: Str.includes("You are the root at the human's terminal.")(prompt),
				ow: Str.includes("`ow cancel <ref>...`")(prompt),
				leaf: Str.includes("You are a leaf")(prompt),
			}).toEqual({ steps: 1, root: true, ow: true, leaf: false });
		}),
	));

test("SessionStart injects nothing when the brief file is missing", () =>
	runTest(
		Effect.gen(function* () {
			const world = yield* worldOf("start-no-brief");
			const answer = yield* leafOf(world, { PI_OWNED_WORK_BRIEF: `${world.root}/gone.brief.json` }).start;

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
			const session = leafOf(world, { HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: socket });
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
				leafOf(world).post(read, "text"),
				leafOf(world, { HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: `${scratch}/missing.sock` }).post(read, "text"),
			]);

			expect(answers).toEqual(["{}", "{}"]);
		}),
	));
