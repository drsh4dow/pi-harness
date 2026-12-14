import { expect, test } from "bun:test";

import {
	type NormalizedBuildSystemPromptOptions,
	type Skill,
	createSyntheticSourceInfo,
} from "@earendil-works/pi-coding-agent";
import * as Str from "effect/String";

import { compose } from "./compose.ts";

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

const composed = (overrides: Partial<NormalizedBuildSystemPromptOptions>) => {
	const given = options(overrides);

	compose(given);

	return given;
};

test("Pi keeps the resolved system, project context and addendum", () => {
	const context = {
		customPrompt: "Personal preferences.",
		contextFiles: [{ path: "/project/AGENTS.md", content: "Project instructions." }],
		appendSystemPrompt: "More instructions.",
	};

	expect(composed(context)).toMatchObject(context);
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
	expect(composed(given).sections["rules"]).toBe(rules);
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

	const section = composed({ skills }).sections["skills"];

	expect(section).toContain("Skills are optional unless requested.");
	expect(section).toContain("`/skill:<name>` or `/skills:<name>`");

	expect(section).toEndWith(
		'\n\n<available_skills dir="/skills">\n- grilling: Grill the user\'s plan.\n- tdd: Red, then green.\n</available_skills>\n<available_skills dir="/web">\n- agent-browser: Drive a real browser.\n</available_skills>',
	);
});

test("a skill whose file is not <dir>/<name>/SKILL.md is listed with its path", () => {
	const skills = [
		skill("notes", "Take notes.", { filePath: "/skills/notes.md" }),
		skill("renamed", "Renamed.", { filePath: "/skills/old-name/SKILL.md" }),
	];

	expect(composed({ skills }).sections["skills"]).toEndWith(
		"\n\n<available_skills>\n- notes (/skills/notes.md): Take notes.\n- renamed (/skills/old-name/SKILL.md): Renamed.\n</available_skills>",
	);
});

test("with no skill the model may invoke, the prompt gets no skills section", () => {
	const skills = [skill("handoff", "Hand off.", { disableModelInvocation: true })];

	expect(composed({ skills }).sections).not.toHaveProperty("skills");
});

test("Pi keeps hidden skills available for explicit invocation", () => {
	const skills = [
		skill("grilling", "Grill the user's plan."),
		skill("handoff", "Hand off.", { disableModelInvocation: true }),
	];

	const prompt = composed({ skills });

	expect(prompt.skills).toEqual(skills);
	expect(prompt.sections["skills"]).toContain("`/skill:<name>` or `/skills:<name>`");
	expect(prompt.sections["skills"]).not.toContain("handoff");
});
