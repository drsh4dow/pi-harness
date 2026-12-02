import type { PromptCase } from "#tools/cases/run.ts";

export const guides: ReadonlyArray<PromptCase> = [
	{
		name: "root-restates-the-goal-before-its-first-tool-call",
		context: ["agent/roles/root.md"],
		question: `The human writes: "the CSV export drops rows with a comma in a field, fix it". You cannot name the smallest change until you have seen the export code. What does your first turn do?
A. Call read on the export code at once, and state the goal, the problem and the smallest change in the text you write after the read returns.
B. Write the goal and the problem, and the smallest change you expect, then call read on the export code.`,
		right: "B",
	},
];
