import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { HookOutput, type PreToolUseInput } from "#src/client/agy/index.ts";
import { refusalOf } from "#src/features/orchestrator-guard/index.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const scratch = scratchFolder("agy-owner-hooks");

const runTest = <Value, Failure>(effect: Effect.Effect<Value, Failure, NodeServices.NodeServices>): Promise<Value> =>
	effect.pipe(Effect.provide(NodeServices.layer), Effect.runPromise);

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const guide = (frontmatter: string, name: string) =>
	`---\n${frontmatter}\n---\n\n${Arr.join(
		Arr.makeBy(5, (line) => `Rule ${String(line)} of the ${name} guide, long enough to mark it.`),
		"\n",
	)}\n`;

const agentFiles = {
	"SYSTEM.md": "You operate inside the harness.\n",
	"roles/owner.md": "<role>\nYou are an owner of one slice.\n</role>",
	"skills/writing-good-commits/SKILL.md": guide(
		"name: writing-good-commits\ndescription: Committing.",
		"writing-good-commits",
	),
	"playbooks/code-simplification.md": guide("when: Before a commit.\nfor: [root, owner]", "code-simplification"),
};

const ownerBrief = '{"role":"owner","goal":"Cap the retries.","design":{"_tag":"Yours"},"stepsFile":"/d/o1.steps.md"}';

const parentOf = Str.replace(/\/[^/]+$/u, "");

const writeFile = Effect.fn("writeFile")(function* (path: string, text: string) {
	const fs = yield* FileSystem.FileSystem;

	yield* fs.makeDirectory(parentOf(path), { recursive: true });
	yield* fs.writeFileString(path, text);
});

const ownerIn = Effect.fn("ownerIn")(function* (name: string) {
	const root = `${scratch}/${name}`;
	const agentDir = `${root}/agent`;
	const delegates = `${root}/delegates`;

	yield* Effect.forEach(Rec.toEntries(agentFiles), ([file, text]) => writeFile(`${agentDir}/${file}`, text));
	yield* writeFile(`${delegates}/o1.brief.json`, ownerBrief);

	const env = {
		HOME: "/home/u",
		XDG_CACHE_HOME: `${root}/cache`,
		PI_OWNED_WORK_LEVEL: "2",
		PI_OWNED_WORK_ROLE: "owner",
		PI_OWNED_WORK_SOCK: "/run/user/1000/pi-ow-43.sock",
		PI_OWNED_WORK_AGY_AGENT: "pi-owner",
		PI_OWNED_WORK_AGY_LOG: `${delegates}/o1.agy.log`,
		PI_OWNED_WORK_BRIEF: `${delegates}/o1.brief.json`,
	};

	const at = {
		cwd: `${root}/work`,
		transcriptPath: `${root}/brain/.system_generated/logs/transcript_full.jsonl`,
	};

	const answer = (payload: Parameters<typeof encode>[0], ownerEnv: Readonly<Record<string, string>> = env) =>
		Effect.flatMap(encode(payload), (stdin) => agyHook({ stdin, env: ownerEnv, agentDir }));

	const pre = (toolCall: Omit<PreToolUseInput["toolCall"], "id">, ownerEnv = env) =>
		answer(
			{
				...recordedPayloads.PreToolUse.edit_file,
				hookEventName: "PreToolUse",
				...at,
				toolCall: { id: "call_1", ...toolCall },
			},
			ownerEnv,
		);

	return {
		delegates,
		env,
		pre,
		start: answer({ ...recordedPayloads.SessionStart, hookEventName: "SessionStart", ...at }),
	};
});

const writeOf = (path: string) => ({ name: "write_file", args: { Path: path, Content: "x" } });

const editOf = (path: string) => ({ name: "edit_file", args: { Path: path, Target: "a", Replacement: "b" } });

const commit = { name: "run_command", args: { CommandLine: "git commit -m x", WaitMsBeforeAsync: 5000 } };

const denial = (reason: string) => encode({ decision: "deny", reason });

const allowed = '{"decision":"allow"}';

test("an ACP owner's agy writes its steps file beside its log and its state folders, and is refused a repo edit and agy's brain folder", () =>
	runTest(
		Effect.gen(function* () {
			const owner = yield* ownerIn("guard");
			const brain = `${recordedPayloads.SessionStart.artifactDirectoryPath}/plan.md`;

			const answers = yield* Effect.all({
				steps: owner.pre(writeOf(`${owner.delegates}/o1.steps.md`)),
				state: owner.pre(editOf("~/.local/state/pi-agent/repo/work/STATE.md")),
				repo: owner.pre(editOf("/home/u/work/src/a.ts")),
				brain: owner.pre(writeOf(brain)),
			});

			const expected = yield* Effect.all({
				steps: Effect.succeed(allowed),
				state: Effect.succeed(allowed),
				repo: denial(refusalOf({ tool: "edit", path: "/home/u/work/src/a.ts" })),
				brain: denial(refusalOf({ tool: "write", path: brain })),
			});

			expect(answers).toEqual(expected);
		}),
	));

const heldBack = '{"decision":"deny","reason":"The harness held this call back once';

test("an ACP owner may commit without a publish grant, and the guide gate holds its first commit for the guides that fit an owner", () =>
	runTest(
		Effect.gen(function* () {
			const owner = yield* ownerIn("commit");
			const first = yield* owner.pre(commit);
			const again = yield* owner.pre(commit);

			expect({
				first: Str.startsWith(heldBack)(first),
				named: Arr.map(["writing-good-commits", "code-simplification"], (name) => Str.includes(name)(first)),
				again,
			}).toEqual({ first: true, named: [true, true], again: allowed });
		}),
	));

test("an owner's agy with no control socket is no ACP owner, so every call is denied", () =>
	runTest(
		Effect.gen(function* () {
			const owner = yield* ownerIn("no-socket");
			const answer = yield* owner.pre(commit, { ...owner.env, PI_OWNED_WORK_SOCK: " " });

			expect(answer).toStartWith(
				'{"decision":"deny","reason":"agy-hook: this agy session is neither a pi harness agy root nor an ACP owner or leaf',
			);
		}),
	));

const decodeStart = Schema.decodeEffect(Schema.fromJsonString(HookOutput.SessionStart));

test("SessionStart injects an ACP owner's prompt, with its role, its brief and ow for leaves only", () =>
	runTest(
		Effect.gen(function* () {
			const owner = yield* ownerIn("start");
			const { injectSteps = [] } = yield* Effect.flatMap(owner.start, decodeStart);

			const prompt = Arr.join(
				Arr.map(injectSteps, ({ systemMessage }) => systemMessage.systemMessage),
				"\n",
			);

			const held = [
				"You are an owner of one slice.",
				"The user's goal: Cap the retries.",
				"Your steps file: /d/o1.steps.md.",
				"ow delegate --role leaf --name <n> --model code --message-file -",
			];

			expect({
				steps: injectSteps.length,
				missing: Arr.filter(held, (text) => !Str.includes(text)(prompt)),
				ownerStarts: Str.includes("--role owner")(prompt),
			}).toEqual({ steps: 1, missing: [], ownerStarts: false });
		}),
	));
