import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
	type BeforeAgentStartEvent,
	createSyntheticSourceInfo,
	type ExtensionContext,
	type NormalizedBuildSystemPromptOptions,
	type Skill,
} from "@earendil-works/pi-coding-agent";

import { prompt } from "#src/features/prompt/index.ts";

// Composes the system prompt the pi extension builds for one role, from the repo's real agent folder.
const [role = "", dir = ""] = process.argv.slice(2);
const agentDir = resolve(import.meta.dirname, "../../agent");
const sessionDir = `${dir}/sessions`;
const sessionId = `${role}-1`;

process.env["PI_CODING_AGENT_DIR"] = agentDir;

const briefs: Record<string, object> = {
	owner: {
		role: "owner",
		goal: "Cap the retries.",
		state: "/state/work",
		facts: "Build with make.",
		sharedDocuments: ["/repo/GLOSSARY.md"],
		ownerRules: "Push only to work branches.",
		design: { _tag: "Yours" },
		stepsFile: "/sessions/owner.steps.md",
		instructions: "Review one diff.",
	},
	leaf: {
		role: "leaf",
		goal: "Cap the retries.",
		destinationFile: "/state/answer.md",
		facts: "Build with make.",
		instructions: "Review one diff.",
	},
};

const envs: Record<string, Record<string, string>> = {
	root: {},
	owner: { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_SLICE: "slice-1" },
	leaf: { PI_OWNED_WORK_LEVEL: "3", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "slice-2" },
};

const brief = briefs[role];

if (brief !== undefined) {
	mkdirSync(sessionDir, { recursive: true });
	writeFileSync(`${sessionDir}/${sessionId}.brief.json`, JSON.stringify(brief));
}

const skill = (name: string, disableModelInvocation = false): Skill => {
	const filePath = `${agentDir}/skills/${name}/SKILL.md`;

	return {
		name,
		description: `The ${name} skill.`,
		filePath,
		baseDir: `${agentDir}/skills/${name}`,
		sourceInfo: createSyntheticSourceInfo(filePath, { source: "local" }),
		disableModelInvocation,
	};
};

const options: NormalizedBuildSystemPromptOptions = {
	customPrompt: "You are a coding agent.\n",
	selectedTools: ["read", "bash", "edit", "secret"],
	hiddenTools: ["secret"],
	toolSnippets: { read: "Read file contents", bash: "Run a command", edit: "Edit a file", secret: "Hidden" },
	toolGuidelines: {
		read: ["Use read to examine files.", "  Read before you edit.  "],
		bash: ["Read before you edit.", ""],
		edit: ["Edit restates the tool's own rules."],
		secret: ["A hidden tool's guideline."],
	},
	promptGuidelines: ["Use read to examine files.", "Keep replies short."],
	appendSystemPrompt: "",
	sections: { tools: "- read: Read file contents" },
	cwd: "/project",
	contextFiles: [],
	skills: [skill("tdd"), skill("architect"), skill("grilling"), skill("unslop", true)],
};

const event: BeforeAgentStartEvent = {
	type: "before_agent_start",
	messageType: "user",
	prompt: "hi",
	systemPrompt: "",
	systemPromptOptions: options,
};

// A test double: the handler reads only these two fields of pi's context.
const ctx = {
	hasUI: false,
	sessionManager: { getSessionDir: () => sessionDir, getSessionId: () => sessionId },
} as unknown as ExtensionContext;

let handler: ((event: BeforeAgentStartEvent, ctx: ExtensionContext) => Promise<unknown>) | undefined;

prompt(envs[role] ?? {})({
	on: (_name: string, registered: typeof handler) => {
		handler = registered;
	},
} as never);

await handler?.(event, ctx);

console.log(
	JSON.stringify(
		{
			customPrompt: options.customPrompt,
			sections: options.sections,
			skills: options.skills.map(({ name }) => name),
		},
		null,
		2,
	),
);
