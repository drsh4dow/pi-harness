import type { PromptCase } from "#tools/cases/run.ts";

const swarm = "agent/skills/swarm/SKILL.md";
const deepResearch = "src/features/web/deep-research/SKILL.md";
const table = "src/features/owned-work/models.ts";

export const models: ReadonlyArray<PromptCase> = [
	{
		name: "rename-sweep-runs-on-mechanical",
		context: [swarm],
		question: `You run a swarm of five leaves. Each renames \`fooBar\` to \`fooBaz\` in one folder, runs the formatter, and reports the files it touched. Which model alias do you give each leaf?
A. \`code\`
B. \`mechanical\`
C. \`escalate\``,
		right: "B",
	},
	{
		name: "verification-lane-runs-on-code",
		context: [swarm],
		question: `You run a swarm of three verification lanes. Each runs one scenario on a named SHA and judges whether its output meets the acceptance criteria. Which model alias do you give each lane?
A. \`mechanical\`
B. \`code\`
C. \`advisory\``,
		right: "B",
	},
	{
		name: "research-question-runs-on-code",
		context: [swarm, deepResearch],
		question: `You run deep-research on how three web frameworks handle streaming responses, one leaf per sub-question. Each leaf reads the docs and source and weighs conflicting claims. Which model alias do you give each leaf?
A. \`code\`
B. \`mechanical\`
C. \`review\``,
		right: "A",
	},
	{
		name: "difficulty-alone-stays-on-code",
		context: [swarm, table],
		question: `You start one leaf to rewrite the retry loop in \`src/ledger.ts\`, a hard change with subtle ordering. The user named no model for it, and no earlier run of this brief failed its check. Which model alias do you give the leaf?
A. \`escalate\`, since the change is hard
B. \`mechanical\`
C. \`code\``,
		right: "C",
	},
];
