import { beforeAll, expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { loadSkills, stageAgyContext } from "#src/client/pi/index.ts";
import { type Role, delegateGuidelines, lastLevelGuideline, ownerGuidelines } from "#src/features/owned-work/index.ts";
import { skillsFor, skillsSection } from "#src/features/prompt/skills.ts";
import { agyPromptOf } from "./index.ts";

const dir = scratchFolder("agy-prompt-test");
const agentDir = `${dir}/agent`;
const cwd = `${dir}/project`;
const briefFile = `${dir}/sessions/leaf-1.brief.json`;
const ownerBriefFile = `${dir}/sessions/owner-1.brief.json`;

const skill = (name: string, audience: string) =>
	`---\nname: ${name}\ndescription: Use for ${name}.\n${audience}---\nBody.`;

const files = {
	"agent/SYSTEM.md": "You operate inside the harness.\n\n<git>\nKeep history linear.\n</git>\n",
	"agent/roles/owner.md": "<role>\nYou are an owner.\n</role>",
	"agent/roles/leaf.md": "<role>\nYou are a leaf on one bounded task.\n</role>",
	"agent/skills/domain-modeling/SKILL.md": skill("domain-modeling", "for: [root]\n"),
	"agent/skills/unslop/SKILL.md": skill("unslop", ""),
	"project/.pi/skills/verify-app/SKILL.md": skill("verify-app", "for: [leaf]\n"),
	"sessions/leaf-1.brief.json":
		'{"role":"leaf","goal":"Cap the retries.","facts":"Build with make.","instructions":"Review one diff."}',
	"sessions/owner-1.brief.json":
		'{"role":"owner","goal":"Cap the retries.","state":"/state/work","facts":"Build with make.","ownerRules":"Push only to work branches.","design":{"_tag":"Yours"},"stepsFile":"/sessions/owner-1.steps.md"}',
};

beforeAll(() =>
	Effect.runPromise(
		Effect.gen(function* () {
			yield* Effect.forEach(Rec.toEntries(files), ([file, text]) =>
				Effect.promise(() => Bun.write(`${dir}/${file}`, text)),
			);

			const { skills } = loadSkills({ cwd, agentDir, includeDefaults: true, skillPaths: [] });

			yield* Effect.forEach(["leaf", "owner"] as const, (role) =>
				Effect.gen(function* () {
					const selected = yield* skillsFor({ role, skills });

					yield* stageAgyContext(role === "leaf" ? briefFile : ownerBriefFile, {
						cwd,
						shared: files["agent/SYSTEM.md"],
						appendSystemPrompt: "Pi addendum.",
						contextFiles: [{ path: `${cwd}/AGENTS.md`, content: "Local constraints." }],
						skills: Option.getOrUndefined(skillsSection(selected.skills)),
					});
				}),
			);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

const [firstDelegateGuideline] = delegateGuidelines;

const promptFor = (role: Role, env: Readonly<Record<string, string>>) =>
	Effect.map(agyPromptOf({ agentDir, cwd, env, role }), ({ prompt }) => prompt);

const leafPrompt = promptFor("leaf", { PI_OWNED_WORK_BRIEF: briefFile });

test("a worker never borrows another working directory's staged context", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const result = yield* Effect.flip(
				agyPromptOf({ agentDir, cwd: dir, env: { PI_OWNED_WORK_BRIEF: briefFile }, role: "leaf" }),
			);

			expect(result._tag).toBe("BriefUnreadable");
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const rootPrompt = promptFor("root", {});

const ownerPrompt = promptFor("owner", { PI_OWNED_WORK_BRIEF: ownerBriefFile });

const missingFrom = (prompt: string, texts: ReadonlyArray<string>) =>
	Arr.filter(texts, (text) => !Str.includes(text)(prompt));

const heldIn = (prompt: string, texts: ReadonlyArray<string>) =>
	Arr.filter(texts, (text) => Str.includes(text)(prompt));

test("a leaf's prompt is SYSTEM.md, its role file, its brief, the tools, then its skills, in that order", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* leafPrompt;

			const marks = [
				"You operate inside the harness.",
				"You are a leaf on one bounded task.",
				"<work>\nThe user's goal: Cap the retries.\n</work>",
				"<project-facts>\nBuild with make.\n</project-facts>",
				"<instructions>\nReview one diff.\n</instructions>",
				"<tools>",
				"Pi addendum.",
				`<project_instructions path="${cwd}/AGENTS.md">\nLocal constraints.`,
				`<available_skills dir="${cwd}/.pi/skills">\n- verify-app: Use for verify-app.\n</available_skills>`,
			];

			const positions = Arr.getSomes(Arr.map(marks, (mark) => Str.indexOf(mark)(prompt)));

			expect({
				missing: missingFrom(prompt, [
					...marks,
					"- unslop: Use for unslop.",
					"<git>\nKeep history linear.\n</git>",
				]),
				positions,
				endsWithSkills: Str.endsWith("</available_skills>\n</skills>")(prompt),
			}).toEqual({ missing: [], positions: Arr.sort(positions, Order.Number), endsWithSkills: true });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a leaf's prompt holds no skill written only for a root, and no way to start delegates", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* leafPrompt;

			const notForLeaves = ["You are an owner", "domain-modeling", "ow delegate", "<rules>"];

			expect(heldIn(prompt, notForLeaves)).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("the tools block names agy's tool for each of pi's file, shell and web tools, and where the human's reading goes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* leafPrompt;

			const held = [
				"- `read` is `read_file`\n- `write` is `write_file`\n- `edit` is `edit_file`\n- `bash` is `run_command`\n- `web_search` is `search_web`",
				"Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.",
			];

			expect(missingFrom(prompt, held)).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{ name: "no brief file named", env: {}, failure: "SchemaError" },
	{ name: "an empty brief file name", env: { PI_OWNED_WORK_BRIEF: "" }, failure: "SchemaError" },
	{
		name: "a brief file that does not exist",
		env: { PI_OWNED_WORK_BRIEF: `${dir}/sessions/gone.brief.json` },
		failure: "BriefUnreadable",
	},
	{ name: "an owner's brief file", env: { PI_OWNED_WORK_BRIEF: ownerBriefFile }, failure: "BriefRoleMismatch" },
])("with $name, the agy leaf prompt fails with $failure", ({ env, failure }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(promptFor("leaf", env));

			expect(error._tag).toBe(failure);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("an agy root's prompt is SYSTEM.md, the delegation rules, the tools with ow, then its skills, in that order, with no role file", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* rootPrompt;

			const marks = [
				"You operate inside the harness.",
				`<rules>\n- ${firstDelegateGuideline}`,
				"<tools>",
				"- `bash` is `run_command`",
				"`ow delegate --name <n> --role <owner|leaf> --model <alias|provider/id>",
				"- domain-modeling: Use for domain-modeling.",
			];

			const positions = Arr.getSomes(Arr.map(marks, (mark) => Str.indexOf(mark)(prompt)));

			expect({
				missing: missingFrom(prompt, marks),
				positions,
				endsWithSkills: Str.endsWith("</available_skills>\n</skills>")(prompt),
				roleFiles: heldIn(prompt, ["<role>"]),
			}).toEqual({ missing: [], positions: Arr.sort(positions, Order.Number), endsWithSkills: true, roleFiles: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("an agy root reads the model aliases, the panel and the delegate parameters a pi root reads in its tools, as ow flags", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* rootPrompt;

			const held = [
				"- `--model`: `provider/id`, or an alias: `lead` (",
				"; `architect` (",
				"; `code` (",
				"; `mechanical` (",
				"The panel: lead, architect, code.",
				"- `--goal`: The user's goal in one sentence. Required unless you name `continues`.",
				"- `--role`: `owner` for a slice",
				"- `--design`: Who settled an owner's design",
				"- `--reviews`: Leaves only",
				"- `--deadline`: Seconds. Only for commands that might hang.",
				"- `--ready`: Output text that means it is up.",
			];

			const leaf = yield* leafPrompt;
			const owner = yield* ownerPrompt;
			const grants = ["allow-publish", "allowPublish"];

			expect({
				missing: missingFrom(prompt, held),
				stateDefault: heldIn(prompt, ["It defaults to yours."]),
				inLeaf: heldIn(leaf, ["`--model`", "The panel"]),
				grants: [heldIn(prompt, grants), heldIn(owner, grants)],
			}).toEqual({ missing: [], stateDefault: [], inLeaf: [], grants: [[], []] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("an agy root's tools teach ow in place of pi's owned-work tools, a brief on stdin and --state, and hold no hc stand-in", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* rootPrompt;

			const ow = [
				"`ow watch --name <n> [--deadline <s>] -- <cmd...>`",
				"`ow serve --name <n> [--ready <text>] -- <cmd...>`",
				"`ow delegate --continues <ref> [--message <text> | --message-file <path|->] [--group <name>]`",
				"`ow group --name <n> <ref>...`",
				"`ow cancel <ref>...`",
				"`ow wait [--timeout <s>] [<ref>...]` hands you no result.",
				"`ow ls`",
				"--message-file - <<'EOF'",
				"Pass `--state <state folder>` when working on a project with a state folder",
				"end your turn. pi wakes you with each result in a new turn.",
			];

			const leafOnly = [
				"You are a leaf",
				"<work>\n",
				"verify-app",
				"hc run",
				"hc wait",
				"hc kill",
				"/tmp/<name>.md",
			];

			expect({ missing: missingFrom(prompt, ow), held: heldIn(prompt, leafOnly) }).toEqual({
				missing: [],
				held: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test.each([
	{ name: "no brief file named", env: {}, failure: "SchemaError" },
	{ name: "a leaf's brief file", env: { PI_OWNED_WORK_BRIEF: briefFile }, failure: "BriefRoleMismatch" },
])("with $name, the agy owner prompt fails with $failure", ({ env, failure }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(promptFor("owner", env));

			expect(error._tag).toBe(failure);
		}).pipe(Effect.provide(NodeServices.layer)),
	),
);

test("an agy owner's prompt is SYSTEM.md, the owner role, its brief, the last-level delegation rules, the tools with leaf-only ow, then its skills, in that order", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* ownerPrompt;

			const marks = [
				"You operate inside the harness.",
				"You are an owner.",
				"The user's goal: Cap the retries.",
				"Your steps file: /sessions/owner-1.steps.md.",
				"<project-facts>\nBuild with make.\n</project-facts>",
				"Push only to work branches.",
				`<rules>\n- ${firstDelegateGuideline}`,
				`- ${lastLevelGuideline}\n</rules>`,
				"<tools>",
				"- `bash` is `run_command`",
				"ow delegate --role leaf --name <n> --model code --message-file - <<'EOF'",
				"- `--goal`: The user's goal in one sentence. It defaults to your own goal.",
				"- `--state`: The work's state folder. It defaults to yours.",
				"- `--role`: `leaf` for",
			];

			const positions = Arr.getSomes(Arr.map(marks, (mark) => Str.indexOf(mark)(prompt)));

			expect({ missing: missingFrom(prompt, marks), positions }).toEqual({
				missing: [],
				positions: Arr.sort(positions, Order.Number),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("an agy owner's prompt holds no root-only text: no owner starts, design flag, or question tool", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const prompt = yield* ownerPrompt;

			const rootOnly = [
				"You are a leaf",
				...ownerGuidelines,
				"--role owner",
				"<owner|leaf>",
				"--design",
				"ask_question",
				"domain-modeling",
				"hc run",
			];

			expect(heldIn(prompt, rootOnly)).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
