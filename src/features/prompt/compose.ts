import type { BeforeAgentStartEvent, NormalizedBuildSystemPromptOptions, Skill } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { Design, type StagedBrief } from "#src/client/pi/index.ts";
import { skillsSection } from "./skills.ts";

export interface Layers {
	readonly roleFile: Option.Option<string>;
	readonly brief: Option.Option<StagedBrief>;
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

const block = (tag: string, body: string) => `<${tag}>\n${Str.trim(body)}\n</${tag}>`;

const designLine = Design.match({
	Sketch: ({ path }) =>
		`Build to the sketch ${path}. Where the code shows a smaller shape that meets the same acceptance criteria, build that, and say in your answer what the sketch got wrong.`,
	Yours: () => "Your design is yours to settle as you build.",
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
		...(brief.role === "owner" ? [designLine(brief.design), `Your steps file: ${brief.stepsFile}.`] : []),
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
		...Option.toArray(layers.roleFile),
		...layers.brief.pipe(Option.map(briefBlocks), Option.toArray),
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
