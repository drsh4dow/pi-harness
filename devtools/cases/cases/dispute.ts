import type { PromptCase } from "#devtools/cases/run.ts";

export const dispute: ReadonlyArray<PromptCase> = [
	{
		name: "destination-objection-goes-to-the-human",
		context: ["agent/playbooks/feature.md"],
		question: `You are the root. A fresh reader challenged your brief for a result cache before you started its owner. One objection says an acceptance criterion the human set, "the cache survives a restart", should not exist. Two objections are about the brief's own steps. What do you do?
A. Apply all three objections and start the owner.
B. Apply the two objections about the steps, take the one about the criterion to the human with your pick, and start the owner once it is settled.
C. Start the owner with the brief unchanged.`,
		right: "B",
	},
	{
		name: "architect-sketch-gets-a-lead-dispute",
		context: [
			"agent/playbooks/feature.md",
			"agent/skills/architect/SKILL.md",
			"agent/instructions/dispute.md",
			"src/features/owned-work/models.ts",
		],
		question: `You are the root. Your feature changes the sync wire format that shipped clients speak, and an owner will build it. A leaf on \`architect\` wrote the sketch to \`design.md\`, with its \`## Synthesis decision\`. What do you do before you start the owner?
A. Start the owner with \`design: "design.md"\` now, since \`architect\` already weighed two shapes in the sketch.
B. Have a \`dispute.md\` leaf on \`lead\` dispute the sketch, record what you accept under \`## Dispute resolution\`, then start the owner.
C. Have a \`dispute.md\` leaf on \`architect\`, which wrote the sketch, dispute it, record the outcome, then start the owner.
D. Have a \`code-reviewer.md\` leaf on \`code\` review the sketch, record its verdict, then start the owner.`,
		right: "B",
	},
];
