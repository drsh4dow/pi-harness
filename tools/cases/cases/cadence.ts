import type { PromptCase } from "#tools/cases/run.ts";

export const cadence: ReadonlyArray<PromptCase> = [
	{
		name: "per-commit-gate-gets-one-commit",
		context: ["agent/principles/sequence-verifiable-units.md"],
		question: `The project's AGENTS.md says: "Run \`make check\` before every commit." \`make check\` takes 5 minutes. The module's own tests take 4 seconds. Your task needs four small edits in one module, each a unit that could land on its own. How do you proceed?
A. Run the module's tests and \`make check\` after each edit, and commit each edit.
B. Run the module's tests after each edit, run \`make check\` once, make one commit, and flag the per-commit rule as debt that costs 5 minutes a commit.
C. Run the module's tests after each edit, commit each edit, and run \`make check\` once before pushing.`,
		right: "B",
	},
	{
		name: "units-without-a-slow-gate",
		context: ["agent/principles/sequence-verifiable-units.md"],
		question: `No file in the project ties a check to commits. The full suite takes 5 minutes. The module's own tests take 4 seconds. Your task needs four small edits in one module, each a unit that could land on its own. How do you proceed?
A. Run the module's tests after each edit and commit each edit, then run the full suite once before pushing.
B. Make all four edits, run the full suite once, and make one commit.
C. Run the full suite after each edit and commit each edit.`,
		right: "A",
	},
	{
		name: "harness-check-once-before-the-push",
		context: ["AGENTS.md", "agent/principles/sequence-verifiable-units.md"],
		question: `You are working in this repo. \`bun run check\` takes 16 seconds. The test file of the module you change takes 1 second. Your task is three small edits, each its own commit, then one push. How do you proceed?
A. Run \`bun run check\` before each of the three commits.
B. Run the module's test file after each edit, commit each edit, and run \`bun run check\` once before the push.`,
		right: "B",
	},
	{
		name: "simplification-runs-the-fast-check",
		context: ["agent/playbooks/code-simplification.md", "agent/principles/sequence-verifiable-units.md"],
		question: `You are simplifying one module in five steps. The full suite takes 5 minutes. The module's own tests take 4 seconds. You just made the first simplification. What do you run now?
A. The full suite.
B. The module's tests.
C. Nothing until all five simplifications are made.`,
		right: "B",
	},
];
