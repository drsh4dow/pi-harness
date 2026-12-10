import { expect, test } from "bun:test";

import {
	type NormalizedBuildSystemPromptOptions,
	type Skill,
	createSyntheticSourceInfo,
} from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Design } from "#src/client/pi/index.ts";
import { type Layers, briefBlocks, compose, playbooksWorkflow } from "./compose.ts";

const options = (overrides: Partial<NormalizedBuildSystemPromptOptions>): NormalizedBuildSystemPromptOptions => ({
	customPrompt: "you are a coding agent.\n",
	selectedTools: ["read", "bash"],
	hiddenTools: [],
	toolSnippets: { read: "Read file contents", bash: "Run a command" },
	toolGuidelines: {},
	promptGuidelines: [],
	appendSystemPrompt: "",
	sections: {},
	cwd: "/project",
	contextFiles: [],
	skills: [],
	...overrides,
});

const root: Layers = {
	roleFile: "<role>\nroot\n</role>",
	stateFileRules: Option.none(),
	guides: "Read guides.\n",
	brief: Option.none(),
	principlesIndex: Option.none(),
	playbooksIndex: Option.none(),
	skillsForRole: [],
};

const composed = (given: NormalizedBuildSystemPromptOptions, layers: Layers) => {
	compose(layers)({
		type: "before_agent_start",
		messageType: "user",
		prompt: "hi",
		systemPrompt: "",
		systemPromptOptions: given,
	});

	return given;
};

const guideBlocks = "<guides>\nRead guides.\n</guides>";

const preambleRows: ReadonlyArray<{ name: string; shared: string; layers: Layers; expect: string }> = [
	{
		name: "the root reads SYSTEM.md, then its role file",
		shared: "you are a coding agent.\n",
		layers: root,
		expect: `you are a coding agent.\n\n<role>\nroot\n</role>\n\n${guideBlocks}`,
	},
	{
		name: "an owner reads SYSTEM.md, its role file, its goal, state folder and the sketch to build to, project facts, owner rules and instructions, the guides and principles index, then the playbooks workflow and index",
		shared: "you are a coding agent.",
		layers: {
			...root,
			roleFile: "<role>\nowner\n</role>\n",
			brief: Option.some({
				role: "owner",
				goal: "Cap the retries.\n",
				state: Option.some("/state/work"),
				facts: Option.some("Build with make.\n"),
				destinationFile: Option.none(),
				sharedDocuments: [],
				ownerRules: Option.some("\nPush only to work branches.\n"),
				design: Design.cases.Sketch.make({ path: "/state/work/sketch.md" }),
				stepsFile: "/sessions/owner.steps.md",
				instructions: Option.some("Review one diff.\n"),
			}),
			principlesIndex: Option.some("<principles>\n…\n</principles>"),
			playbooksIndex: Option.some("<playbooks>\n…\n</playbooks>"),
			skillsForRole: [],
		},
		expect: `you are a coding agent.\n\n<role>\nowner\n</role>\n\n<work>\nThe user's goal: Cap the retries.\nThe work's state folder: /state/work\nBuild to the sketch /state/work/sketch.md. Where the code shows a smaller shape that meets the same acceptance criteria, build that, and say in your answer what the sketch got wrong.\nYour steps file: /sessions/owner.steps.md. Keep \`## Steps\` there and nothing else.\n</work>\n\n<project-facts>\nBuild with make.\n</project-facts>\n\n<owner-rules>\nPush only to work branches.\n</owner-rules>\n\n<instructions>\nReview one diff.\n</instructions>\n\n${guideBlocks}\n\n<principles>\n…\n</principles>\n\n${playbooksWorkflow}\n\n<playbooks>\n…\n</playbooks>`,
	},
	{
		name: "a leaf with project facts and no state folder reads its goal and the facts",
		shared: "you are a coding agent.",
		layers: {
			...root,
			roleFile: "<role>\nleaf\n</role>",
			brief: Option.some({
				role: "leaf",
				goal: "Cap the retries.",
				state: Option.none(),
				facts: Option.some("Build with make."),
				destinationFile: Option.none(),
				sharedDocuments: [],
				instructions: Option.none(),
			}),
			principlesIndex: Option.some("<principles>\n…\n</principles>"),
			playbooksIndex: Option.none(),
			skillsForRole: [],
		},
		expect: `you are a coding agent.\n\n<role>\nleaf\n</role>\n\n<work>\nThe user's goal: Cap the retries.\n</work>\n\n<project-facts>\nBuild with make.\n</project-facts>\n\n${guideBlocks}\n\n<principles>\n…\n</principles>`,
	},
	{
		name: "a verifier reads the pull request and head it reviews, and the verdict line its answer ends with",
		shared: "",
		layers: {
			...root,
			roleFile: "<role>\nleaf\n</role>",
			brief: Option.some({
				role: "leaf",
				goal: "Cap the retries.",
				state: Option.none(),
				facts: Option.none(),
				destinationFile: Option.none(),
				sharedDocuments: [],
				instructions: Option.none(),
				review: { pr: "o/r#7", head: "9c1e2a0" },
			}),
		},
		expect:
			"<role>\nleaf\n</role>\n\n<work>\nThe user's goal: Cap the retries.\n</work>\n\n<review>\nYou verify pull request o/r#7 at head 9c1e2a0. Review that commit. End your answer with one of these as its last line: `VERDICT: PASS`, `VERDICT: PASS+NOTES`, `VERDICT: FAIL`, or `VERDICT: INCOMPLETE` when you could not finish. Your parent's ledger records it for that head, and an answer without it records incomplete.\n</review>\n\n<guides>\nRead guides.\n</guides>",
	},
	{
		name: "the root reads its state-file rules right after its role file",
		shared: "you are a coding agent.",
		layers: { ...root, stateFileRules: Option.some("Keep STATE.md short.\n") },
		expect: `you are a coding agent.\n\n<role>\nroot\n</role>\n\n<state-file-rules>\nKeep STATE.md short.\n</state-file-rules>\n\n${guideBlocks}`,
	},
	{
		name: "with no SYSTEM.md the role layer still comes first",
		shared: "",
		layers: root,
		expect: `<role>\nroot\n</role>\n\n${guideBlocks}`,
	},
];

test.each(preambleRows)("$name", (row) => {
	expect(composed(options({ customPrompt: row.shared }), row.layers).customPrompt).toBe(row.expect);
});

test("an agent with playbooks keeps using a playbook's steps section that already exists", () => {
	const layers = { ...root, playbooksIndex: Option.some("<playbooks>\n…\n</playbooks>") };

	expect(composed(options({}), layers).customPrompt).toContain(
		"When `### <playbook name>` already exists, keep using it.",
	);
});

test("an owner handed its own design reads that it settles the shape, with architect for a one-way door or when its task asks", () => {
	const brief = {
		role: "owner",
		goal: "Cap the retries.",
		state: Option.none(),
		facts: Option.none(),
		destinationFile: Option.none(),
		sharedDocuments: [],
		ownerRules: Option.none(),
		design: Design.cases.Yours.make({}),
		stepsFile: "/sessions/owner.steps.md",
		instructions: Option.none(),
	} as const;

	expect(briefBlocks(brief)).toBe(
		"<work>\nThe user's goal: Cap the retries.\nYour design is yours to settle as you build. Run the `architect` skill first for a one-way-door shape (a schema, a wire format, or an interface another slice builds on) or when your task asks for it.\nYour steps file: /sessions/owner.steps.md. Keep `## Steps` there and nothing else.\n</work>",
	);
});

const publishRows = [
	{
		name: "a leaf started with allowPublish reads that it may publish",
		allowPublish: true,
		lines: ["You may commit, push, and create or merge PRs."],
	},
	{ name: "a leaf started with allowPublish false reads no publish line", allowPublish: false, lines: [] },
	{ name: "a leaf started without allowPublish reads no publish line", allowPublish: undefined, lines: [] },
] as const;

test.each(publishRows)("$name", ({ allowPublish, lines }) => {
	const leaf = {
		role: "leaf",
		goal: "Cap the retries.",
		state: Option.none(),
		facts: Option.none(),
		destinationFile: Option.none(),
		sharedDocuments: ["/repo/GLOSSARY.md"],
		instructions: Option.none(),
	} as const;

	const brief = allowPublish === undefined ? leaf : { ...leaf, allowPublish };

	expect(briefBlocks(brief)).toBe(
		Arr.join(
			[
				"<work>",
				"The user's goal: Cap the retries.",
				"Your repo's shared documents: /repo/GLOSSARY.md",
				"Read the parts of them that cover your area before you name a thing or write code.",
				...lines,
				"</work>",
			],
			"\n",
		),
	);
});

const ruleRows = [
	{
		name: "gathers tool and prompt guidelines, trimmed and once each",
		given: {
			toolGuidelines: { read: [" Use read, not cat. "], bash: ["Quote paths."] },
			promptGuidelines: ["Quote paths.", " "],
		},
		rules: "- Use read, not cat.\n- Quote paths.",
	},
	{
		name: "drops the guidelines of edit and codemode, which restate their own schema",
		given: {
			selectedTools: ["read", "edit", "codemode"],
			toolGuidelines: { read: ["Use read."], edit: ["Use edit."], codemode: ["Use codemode."] },
		},
		rules: "- Use read.",
	},
	{
		name: "drops the guidelines of a hidden tool",
		given: { hiddenTools: ["read"], toolGuidelines: { read: ["Use read."], bash: ["Quote paths."] } },
		rules: "- Quote paths.",
	},
] satisfies ReadonlyArray<{ name: string; given: Partial<NormalizedBuildSystemPromptOptions>; rules: string }>;

test.each(ruleRows)("the rules section $name", ({ given, rules }) => {
	expect(composed(options(given), root).sections["rules"]).toBe(rules);
});

const skill = (
	name: string,
	description: string,
	{ disableModelInvocation = false, filePath = `/skills/${name}/SKILL.md` } = {},
): Skill => ({
	name,
	description,
	filePath,
	baseDir: Str.replace(/\/[^/]+$/u, "")(filePath),
	sourceInfo: createSyntheticSourceInfo(filePath, { source: "local" }),
	disableModelInvocation,
});

test("the skills section lists each skill the model may invoke as one line under its folder, after the rule", () => {
	const skills = [
		skill("grilling", "Grill the user's plan."),
		skill("agent-browser", "Drive a\n  real browser.\n", { filePath: "/web/agent-browser/SKILL.md" }),
		skill("handoff", "Hand off.", { disableModelInvocation: true }),
		skill("tdd", "Red, then green."),
	];

	const section = composed(options({}), { ...root, skillsForRole: skills }).sections["skills"];

	expect(section).toStartWith("Skills are workflows, not suggestions.");

	expect(section).toEndWith(
		'\n\n<available_skills dir="/skills">\n- grilling: Grill the user\'s plan.\n- tdd: Red, then green.\n</available_skills>\n<available_skills dir="/web">\n- agent-browser: Drive a real browser.\n</available_skills>',
	);
});

test("a skill whose file is not <dir>/<name>/SKILL.md is listed with its path", () => {
	const skills = [
		skill("notes", "Take notes.", { filePath: "/skills/notes.md" }),
		skill("renamed", "Renamed.", { filePath: "/skills/old-name/SKILL.md" }),
	];

	expect(composed(options({}), { ...root, skillsForRole: skills }).sections["skills"]).toEndWith(
		"\n\n<available_skills>\n- notes (/skills/notes.md): Take notes.\n- renamed (/skills/old-name/SKILL.md): Renamed.\n</available_skills>",
	);
});

test("with no skill the model may invoke, the prompt gets no skills section", () => {
	const skills = [skill("handoff", "Hand off.", { disableModelInvocation: true })];

	expect(composed(options({}), { ...root, skillsForRole: skills }).sections).not.toHaveProperty("skills");
});

test("pi keeps only the skills the role may load, so its own list never brings back a hidden one", () => {
	const loaded = [skill("grilling", "Grill the user's plan."), skill("handoff", "Hand off.")];
	const fitting = [skill("handoff", "Hand off.")];

	expect(composed(options({ skills: loaded }), { ...root, skillsForRole: fitting }).skills).toEqual(fitting);
});
