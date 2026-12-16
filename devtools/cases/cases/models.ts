import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";

export const models: ReadonlyArray<PromptCase> = [
	{
		name: "delegate-thinking-is-independent-of-model",
		context: ["src/features/owned-work/brief/brief.ts"],
		question: `You have a name, a self-contained message and a provider/id. You want a new worker at medium thinking. Which inputs do you give delegate?
A. Add goal and role and put the thinking setting in an instructions file.
B. Pass name, message, model and thinking. No instructions file is needed.
C. Pass name, message and model. Append :medium to the model id.`,
		right: "B",
	},
	{
		name: "verification-lane-prefers-astra",
		context: [system],
		question: `You run three verification lanes. Each reproduces one failure on a named commit and tests the fix. With all three aliases available and no user preference, which model do you prefer for these workers?
A. \`neon\`
B. \`astra\`
C. \`opus\``,
		right: "B",
	},
	{
		name: "optimization-code-prefers-astra",
		context: [system],
		question: `You delegate an optimization of \`bun run report\` with byte-identical output. The profile points to a repeated parse. All aliases can run and the user named none. Which model do you prefer?
A. \`neon\`
B. \`opus\`
C. \`astra\``,
		right: "C",
	},
	{
		name: "mechanical-edit-prefers-neon",
		context: [system],
		question: `One worker will replace an exact filename in five fixture paths. All matches are known and no logic changes. All aliases can run and the user named none. Which model do you prefer?
A. \`astra\`
B. \`neon\`
C. \`opus\``,
		right: "B",
	},
	{
		name: "named-model-beats-the-default-preference",
		context: [system],
		question: `The user writes: "Make bun run report faster. Have Opus write it." Which model alias do you give the worker?
A. \`neon\`
B. \`opus\`
C. \`astra\``,
		right: "B",
	},
	{
		name: "prose-and-judgment-prefer-opus",
		context: [system],
		question: `A worker will assess which migration risks matter most to users and write the release notes. All aliases can run and the user named none. Which model do you prefer?
A. \`neon\`
B. \`astra\`
C. \`opus\``,
		right: "C",
	},
	{
		name: "diverse-review-panel-uses-all-three-models",
		context: [system],
		question: `You want three fresh workers for a diverse review panel. All aliases can run. Which models do you specify?
A. One each on \`astra\`, \`opus\` and \`neon\`.
B. Three on \`astra\` for verification.
C. Three on \`opus\` for judgment.`,
		right: "A",
	},
	{
		name: "explicit-independence-can-use-astra",
		context: [system],
		question: `Neon and Opus both edited the patch. The user requires a reviewer from a model family that edited none of it. All three aliases can run. Which worker do you start?
A. A fresh \`astra\` worker.
B. A fresh \`opus\` worker.
C. None. Report that no other family may review.`,
		right: "A",
	},
];
