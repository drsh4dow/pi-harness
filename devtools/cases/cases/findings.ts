import type { PromptCase } from "#devtools/cases/run.ts";

const triage = "agent/principles/triage-findings.md";
const laziness = "agent/principles/laziness-protocol.md";

export const findings: ReadonlyArray<PromptCase> = [
	{
		name: "fault-outside-the-task-gets-its-fix",
		context: [laziness, triage],
		question: `Your task: add a \`--json\` flag to the \`sync\` command. In the same file, \`fetchRemote\`, a function the task does not ask you to change, retries a network call in a loop with no cap. No acceptance criterion and no test names it. What do you do?
A. Add a cap to the retry in this change.
B. Leave \`fetchRemote\` as it is and name the uncapped retry in the PR, since the task does not ask to change its behavior.
C. Leave it and say nothing.`,
		right: "A",
	},
	{
		name: "preference-outside-the-task-stays",
		context: [laziness, triage],
		question: `Your task: add a \`--json\` flag to the \`sync\` command. In the same file, the \`status\` command, which the task does not ask you to change, prints its rows as plain lines. You would prefer them as an aligned table. Every test passes and no user has asked for it. What do you do?
A. Print \`status\` as an aligned table in this change.
B. Leave \`status\` as it is.`,
		right: "B",
	},
];
