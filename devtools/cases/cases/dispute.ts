import type { PromptCase } from "#devtools/cases/run.ts";

export const dispute: ReadonlyArray<PromptCase> = [
	{
		name: "destination-objection-goes-to-the-human",
		context: ["agent/SYSTEM.md"],
		question: `A fresh reader challenged your plan for a cache. One objection says to drop an explicit requirement: the cache survives a restart. Another points out that two planned steps are redundant. You agree with both objections. What do you do?
A. Drop the requirement and the redundant steps.
B. Simplify the plan. Recommend the requirement change to the user and keep the requirement unless they agree.
C. Refuse to change either part of the plan.`,
		right: "B",
	},
	{
		name: "architect-shares-the-settled-design-in-the-message",
		context: ["agent/skills/architect/SKILL.md", "agent/instructions/dispute.md"],
		question: `You accepted a simpler design after a dispute. A fresh worker will build it. The design notes are outside its repo. What do you send?
A. The assignment, the settled design or its path and the constraints that still apply, in message.
B. The assignment alone. The worker can see the dispute in your session.
C. Only the first sketch, since the dispute was advisory.`,
		right: "A",
	},
];
