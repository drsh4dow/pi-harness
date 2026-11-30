import type { PromptCase } from "#tools/cases/run.ts";

export const authoring: ReadonlyArray<PromptCase> = [
	{
		name: "reason-decides-an-unnamed-case",
		context: ["agent/playbooks/authoring-a-skill.md"],
		question: `You are adding one rule to a principle file that other agents read. Which line do you write?
A. Put the unit last in a name.
B. Put the unit last in a name, so names that belong together sort together and line up.`,
		right: "B",
	},
	{
		name: "reason-only-restates-the-rule",
		context: ["agent/playbooks/authoring-a-skill.md"],
		question: `You are adding one rule to a principle file that other agents read. Which line do you write?
A. Run the formatter before you commit.
B. Run the formatter before you commit, so the code you commit is formatted.`,
		right: "A",
	},
];
