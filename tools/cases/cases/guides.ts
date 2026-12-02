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
	{
		name: "a-skill-is-done-at-its-last-completion-criterion",
		context: ["src/features/prompt/skills.ts"],
		question: `You ran every step of a loaded skill to its completion criterion. The skill has no checklist section. What next?
A. Treat the skill as done and go on with the task.
B. Write a checklist for the skill and verify against it before you go on.`,
		right: "A",
	},
	{
		name: "a-small-task-still-runs-every-skill-step",
		context: ["src/features/prompt/skills.ts"],
		question: `A loaded skill's step 2 says to write a failing test first. The fix is one line, and the skill has no table of excuses. What do you do?
A. Write the failing test, then the fix.
B. Write the fix and skip the test, since nothing in the skill rules out skipping for a one-line fix.`,
		right: "A",
	},
];
