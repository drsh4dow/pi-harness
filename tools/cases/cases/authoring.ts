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
	{
		name: "deterministic-checks-decide-without-a-judge",
		context: ["agent/playbooks/eval.md"],
		question: `You run the Eval playbook on a change to a skill that should make agents add a \`--dry-run\` flag to each new CLI command. Your check is a script that runs each candidate's CLI with \`--dry-run\` and confirms no file changed. It passes on all 6 variant runs and fails on all 6 control runs. You are at step 5. What do you do?
A. Spawn one blinded judge on another model family, as step 5 says, to score both sets.
B. Spawn no judge, since the script's result already decides the outcome.`,
		right: "B",
	},
];
