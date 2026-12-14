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

const restating = ["edit", "codemode"];

const rulesSection = (options: NormalizedBuildSystemPromptOptions) => {
	const declared = Arr.difference(options.selectedTools, options.hiddenTools);
	const guided = Arr.difference(declared, restating);

	const guidelines = [
		...Arr.flatMap(guided, (name) => options.toolGuidelines[name] ?? []),
		...options.promptGuidelines,
	];

	const trimmed = Arr.map(guidelines, Str.trim);
	const rules = Arr.dedupe(Arr.filter(trimmed, Str.isNonEmpty));

	return bullets(rules);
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
	options.sections["rules"] = rulesSection(options);

	const skills = skillsSection(options.skills);

	if (Option.isSome(skills)) {
		options.sections["skills"] = skills.value;
	}
};
