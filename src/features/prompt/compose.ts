import type { BeforeAgentStartEvent, NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Design, type StagedBrief } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

export interface Layers {
	readonly roleFile: string;
	readonly stateFileRules: Option.Option<string>;
	readonly guides: string;
	readonly brief: Option.Option<StagedBrief>;
	readonly principlesIndex: Option.Option<string>;
	readonly playbooksIndex: Option.Option<string>;
	readonly skillsForRole: ReadonlyArray<Skill>;
}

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

export const playbooksWorkflow = `<playbooks-workflow>
A playbook's file is \`<name>.md\` in the \`dir\` of \`<playbooks>\`, and \`playbooks/<name>.md\` in any skill or playbook is that file. A chore, a quick question, or a fully specified small edit needs no playbook.

- Several playbooks can match, and a step can send you to another. When the work changes kind, such as an investigation that turns into a bug fix, read the playbook for the new kind then.
- A playbook is the base of your workflow. Run its steps in order, each to its check, and add what the task needs around them.
- A large or cross-cutting effort, a standing project-scale program, work the user steps away from, or work that needs a process no playbook fits routes to the **figure-it-out** skill, even when a narrower playbook fits.
- Keep your playbooks' steps under \`## Steps\`, in \`STATE.md\` for a root and in your steps file for an owner. On reading a playbook, add \`### <playbook name>\` and a line per numbered step, \`- [ ] <n>. <the step's opening sentence>\`. When \`### <playbook name>\` already exists, keep using it. Your own items go under \`### task\`. Mark a step \`- [x]\` once its check passes, or \`- [-]\` with \`skip: <reason>\` when you do not run it as written. Before your final reply, mark every step, so a line still open is work that goes on.
- End with the reply the playbook asks for, with a one-line \`skip: <reason>\` for each step you did not run as written.
</playbooks-workflow>`;

const block = (tag: string, body: string) => `<${tag}>\n${Str.trim(body)}\n</${tag}>`;

const designLine = Design.match({
	Sketch: ({ path }) =>
		`Build to the sketch ${path}. Where the code shows a smaller shape that meets the same acceptance criteria, build that, and say in your answer what the sketch got wrong.`,
	Yours: () =>
		"Your design is yours to settle as you build. Run the `architect` skill first for a one-way-door shape (a schema, a wire format, or an interface another slice builds on) or when your task asks for it.",
});

const reviewText = (pr: string, head: string) =>
	`You verify pull request ${pr} at head ${head}. Review that commit. End your answer with one of these as its last line: \`VERDICT: PASS\`, \`VERDICT: PASS+NOTES\`, \`VERDICT: FAIL\`, or \`VERDICT: INCOMPLETE\` when you could not finish. Your parent's ledger records it for that head, and an answer without it records incomplete.`;

export const briefBlocks = (brief: StagedBrief): string => {
	const workLines = [
		`The user's goal: ${Str.trim(brief.goal)}`,
		...brief.state.pipe(
			Option.map((state) => `The work's state folder: ${Str.trim(state)}`),
			Option.toArray,
		),
		...brief.destinationFile.pipe(
			Option.map((file) => `The work's destination and acceptance criteria live in ${file}.`),
			Option.toArray,
		),
		...(brief.role === "owner"
			? [designLine(brief.design), `Your steps file: ${brief.stepsFile}. Keep \`## Steps\` there and nothing else.`]
			: []),
		...(Arr.isReadonlyArrayNonEmpty(brief.sharedDocuments)
			? [
					`Your repo's shared documents: ${Arr.join(brief.sharedDocuments, ", ")}`,
					"Read the parts of them that cover your area before you name a thing or write code.",
				]
			: []),
		...(brief.role === "leaf" && brief.allowPublish === true
			? ["You may commit, push, and create or merge PRs."]
			: []),
	];

	const ownerRules = brief.role === "owner" ? brief.ownerRules : Option.none();
	const review = Option.fromUndefinedOr(brief.role === "leaf" ? brief.review : undefined);

	const blocks = [
		block("work", Arr.join(workLines, "\n")),
		...brief.facts.pipe(
			Option.map((facts) => block("project-facts", facts)),
			Option.toArray,
		),
		...ownerRules.pipe(
			Option.map((rules) => block("owner-rules", rules)),
			Option.toArray,
		),
		...review.pipe(
			Option.map(({ pr, head }) => block("review", reviewText(pr, head))),
			Option.toArray,
		),
		...brief.instructions.pipe(
			Option.map((text) => block("instructions", text)),
			Option.toArray,
		),
	];

	return Arr.join(blocks, "\n\n");
};

export const preamble = ({ shared, layers }: { readonly shared: string; readonly layers: Layers }): string => {
	const parts = [
		shared,
		layers.roleFile,
		...layers.stateFileRules.pipe(
			Option.map((rules) => block("state-file-rules", rules)),
			Option.toArray,
		),
		...layers.brief.pipe(Option.map(briefBlocks), Option.toArray),
		block("guides", layers.guides),
		...Option.toArray(layers.principlesIndex),
		...layers.playbooksIndex.pipe(
			Option.map((index) => `${playbooksWorkflow}\n\n${index}`),
			Option.toArray,
		),
	];

	return Arr.join(Arr.filter(Arr.map(parts, Str.trim), Str.isNonEmpty), "\n\n");
};

export const compose = (layers: Layers) => (event: BeforeAgentStartEvent) => {
	const options = event.systemPromptOptions;

	options.customPrompt = preamble({ shared: options.customPrompt ?? "", layers });
	options.sections["rules"] = rulesSection(options);

	options.skills = [...layers.skillsForRole];

	const skills = skillsSection(layers.skillsForRole);

	if (Option.isSome(skills)) {
		options.sections["skills"] = skills.value;
	}
};
