import type { BeforeAgentStartEvent, NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Design, type StagedBrief } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

export interface Layers {
	readonly roleFile: string;
	readonly guides: string;
	readonly triggers: string;
	readonly brief: Option.Option<StagedBrief>;
	readonly principlesIndex: Option.Option<string>;
	readonly playbooksIndex: Option.Option<string>;
	readonly skillsForRole: ReadonlyArray<Skill>;
}

const bullets = (lines: ReadonlyArray<string>) =>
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
Playbooks, listed under \`<playbooks>\` as \`name: when\`, are the workflows for each kind of work. A playbook's file is \`<name>.md\` in the \`dir\` that \`<playbooks>\` names, and \`playbooks/<name>.md\` in any skill or playbook is that file.

- Several playbooks can match a task, and a step can send you to another playbook. When the work changes kind, such as an investigation that turns into a bug fix, read the playbook for the new kind then.
- A playbook is the base of your workflow for that work. Run its steps in order, each to its check, and add what the task needs around them.
- A large or cross-cutting effort (a migration across many call sites, an ambitious multi-part change), or work the user steps away from to trust later, routes to the **figure-it-out** skill even when a narrower playbook like Feature fits. Use **figure-it-out** whenever no playbook fits work that needs a process. It designs a bespoke, rigorous playbook for the task. A standing project-scale program (multi-day, many stacked PRs, a fleet of delegates under one coordinator) routes to \`playbooks/orchestrate.md\` instead. A chore, a quick question, or a fully specified small edit needs no playbook.
- Keep the steps of your playbooks under \`## Steps\`: in \`STATE.md\` for a root, in your steps file for an owner. On reading a playbook, add \`### <playbook name>\` and a line per numbered step, \`- [ ] <n>. <the step's opening sentence>\`. Your own items go under \`### task\`. Mark a step \`- [x]\` once its check passes, or \`- [-]\` with \`skip: <reason>\` after the sentence when you do not run it as written. Before your final reply, mark every step you finished or passed over, so a line still open is work that goes on.
- End with the reply the playbook asks for. Before you send it, walk the playbook's numbered steps, and give each step you did not run as written a one-line \`skip: <reason>\` that names the step, taken from \`## Steps\`.
</playbooks-workflow>`;

const block = (tag: string, body: string) => `<${tag}>\n${Str.trim(body)}\n</${tag}>`;

const designTriggers = [
	{ skill: "architect", line: "A one-way-door shape: `architect`." },
	{ skill: "arena", line: "A bakeoff: `arena`." },
	{ skill: "interrogate", line: "A contested design: `interrogate`." },
];

const triggersBlock = (triggers: string, skills: ReadonlyArray<Skill>) => {
	const design = Arr.flatMap(designTriggers, ({ skill, line }) =>
		Arr.some(skills, ({ name, disableModelInvocation }) => name === skill && !disableModelInvocation) ? [line] : [],
	);

	return block(
		"triggers",
		Arr.isArrayNonEmpty(design) ? `${Str.trim(triggers)}\n- ${Arr.join(design, " ")}` : triggers,
	);
};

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
		...Option.toArray(Option.map(brief.state, (state) => `The work's state folder: ${Str.trim(state)}`)),
		...Option.toArray(
			Option.map(brief.destinationFile, (file) => `The work's destination and acceptance criteria live in ${file}.`),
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
	];

	const ownerRules = brief.role === "owner" ? brief.ownerRules : Option.none();
	const review = Option.fromUndefinedOr(brief.role === "leaf" ? brief.review : undefined);

	const blocks = [
		block("work", Arr.join(workLines, "\n")),
		...Option.toArray(Option.map(brief.facts, (facts) => block("project-facts", facts))),
		...Option.toArray(Option.map(ownerRules, (rules) => block("owner-rules", rules))),
		...Option.toArray(Option.map(review, ({ pr, head }) => block("review", reviewText(pr, head)))),
		...Option.toArray(Option.map(brief.instructions, (text) => block("instructions", text))),
	];

	return Arr.join(blocks, "\n\n");
};

export const compose = (layers: Layers) => (event: BeforeAgentStartEvent) => {
	const options = event.systemPromptOptions;

	const parts = [
		options.customPrompt ?? "",
		layers.roleFile,
		...Option.toArray(Option.map(layers.brief, briefBlocks)),
		block("guides", layers.guides),
		triggersBlock(layers.triggers, layers.skillsForRole),
		...Option.toArray(layers.principlesIndex),
		...Option.toArray(Option.map(layers.playbooksIndex, (index) => `${playbooksWorkflow}\n\n${index}`)),
	];

	options.customPrompt = Arr.join(Arr.filter(Arr.map(parts, Str.trim), Str.isNonEmpty), "\n\n");
	options.sections["rules"] = rulesSection(options);

	options.skills = [...layers.skillsForRole];

	const skills = skillsSection(layers.skillsForRole);

	if (Option.isSome(skills)) {
		options.sections["skills"] = skills.value;
	}
};
