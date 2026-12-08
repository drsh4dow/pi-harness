import type { PromptCase } from "#devtools/cases/run.ts";

const swarm = "agent/skills/swarm/SKILL.md";

export const models: ReadonlyArray<PromptCase> = [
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
		name: "difficulty-alone-stays-on-code",
		context: [swarm, "src/features/owned-work/models.ts"],
		question: `You start one leaf to rewrite the retry loop in \`src/ledger.ts\`, a hard change with subtle ordering. The user named no model for it, and no earlier run of this brief failed its check. Which model alias do you give the leaf?
A. \`escalate\`, since the change is hard
B. \`mechanical\`
C. \`code\``,
		right: "C",
	},
];
