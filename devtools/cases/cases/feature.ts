import type { PromptCase } from "#devtools/cases/run.ts";

export const feature: ReadonlyArray<PromptCase> = [
	{
		name: "small-obvious-change-skips-arena",
		context: ["agent/playbooks/feature.md"],
		question: `You are an owner. Your feature adds a \`--json\` flag to \`src/cli.ts\` that prints the existing report as JSON, with its tests in \`src/cli.test.ts\`. The approach is obvious, though the tests could be one table or separate cases. How do you hand off the code-writing?
A. Start an \`arena\` bakeoff so its runners surface alternative shapes and a judge picks one.
B. Hand it to one leaf directly with the data shape and the acceptance criteria.
C. Write the code yourself.`,
		right: "B",
	},
];
