import type { NormalizedBuildSystemPromptOptions } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import type { StagedBrief } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

export const bullets = (lines: ReadonlyArray<string>) =>
	Arr.join(
		Arr.map(lines, (line) => `- ${line}`),
		"\n",
	);

const rulesSection = (options: NormalizedBuildSystemPromptOptions) => {
	const declared = Arr.difference(options.selectedTools, options.hiddenTools);
	const has = (name: string) => Arr.contains(declared, name);
	const shell = has("bash") && !Arr.some(["grep", "find", "ls"], has);
	const core = Arr.filter(["read", "bash", "edit", "write"], has);

	return bullets([
		...(shell ? ["Use bash for file operations like ls, rg, find"] : []),
		...Arr.flatMap(core, (name) => options.toolGuidelines[name] ?? []),
		"Be concise in your responses",
		"Show file paths clearly when working with files",
		...(has("codemode") ? ["Prefer codemode over multiple tool calls"] : []),
	]);
};

export const workerPrompt = ({ shared, brief }: { readonly shared: string; readonly brief: StagedBrief }) => {
	const parts = [
		Str.trim(shared),
		"You are a worker. Your final reply goes to your parent.",
		...(brief.readOnly ? ["This assignment is read-only."] : []),
		...brief.instructions.pipe(
			Option.map((text) => `<instructions>\n${Str.trim(text)}\n</instructions>`),
			Option.toArray,
		),
	];

	return Arr.join(Arr.filter(parts, Str.isNonEmpty), "\n\n");
};

export const compose = (options: NormalizedBuildSystemPromptOptions) => {
	const rules = rulesSection(options);

	options.sections["rules"] = rules;

	const skills = skillsSection(options.skills);

	if (Option.isSome(skills)) {
		options.sections["skills"] = skills.value;
	}

	return `<rules>\n${rules}\n</rules>`;
};
