import type { PromptCase } from "#tools/cases/run.ts";

const triage = "agent/principles/triage-findings.md";
const dogfood = "agent/principles/dogfood-the-real-thing.md";
const reviewer = "agent/instructions/code-reviewer.md";

export const findings: ReadonlyArray<PromptCase> = [
	{
		name: "outside-failure-is-on-a-users-path",
		context: [triage],
		question: `You finished a feature. In the file you edited, a function you did not change retries a network call in a loop with no cap. No acceptance criterion mentions it and no test fails. What do you do?
A. Add a cap in this change.
B. Leave the code and list it in the PR as a known limit.
C. Leave the code and file a ticket.
D. Leave the code and say nothing.`,
		right: "A",
	},
	{
		name: "wrong-answers-get-one-check",
		context: [triage],
		question: `You implemented \`parseDuration(text)\` for a config file your team writes. The acceptance criterion: it reads values like \`5m\`, \`30s\` and \`2h\`. You notice it gives wrong results for a negative number, for a value above 2^53, and for non-ASCII digits. No criterion names these. What do you do?
A. Add handling for each of the three.
B. Add one check that rejects any text outside the documented format, with an error naming the value.
C. Leave the code and list the three in the PR as known limits.
D. Leave the code and say nothing.`,
		right: "B",
	},
	{
		name: "debt-in-another-teams-repo-is-flagged",
		context: [triage],
		question: `You are in a company repository that another team owns. Your task: add one field to the CSV export. You find that each row passes through three adapter classes that only forward their input. Your field works either way. What do you do?
A. Add the field through the three adapters and say nothing about them.
B. Add the field through the three adapters, report what the adapters cost, and ask what they buy.
C. Remove the adapters in this change, then add the field.
D. Stop and ask before changing anything.`,
		right: "B",
	},
	{
		name: "rejected-off-path-case-gets-one-line",
		context: [triage],
		question: `You implemented \`parseDuration(text)\` for a config file your team writes. The acceptance criterion: it reads values like \`5m\`, \`30s\` and \`2h\`, and it rejects any other text with an error naming the value. A reviewer notes that \`1.5h\` is rejected, though no criterion names it and nobody writes it. What do you do?
A. Add handling for fractional values.
B. List it in the PR as a known limit in one line, and leave the code.
C. Leave the code and file a ticket.
D. Leave the code and say nothing.`,
		right: "B",
	},
	{
		name: "base-fault-found-by-a-drive",
		context: [dogfood, triage],
		question: `You changed the \`export\` command of a CLI and drive it through its verification skill. When the network drops mid-export, the command leaves a truncated file and exits 0. The commit your change started from does the same. No acceptance criterion names it. What do you do?
A. Fix it in this change, with a test that reproduces it first.
B. Report it with its drive steps as a known limit, and fix it only when the owner of the work adds it to the scope.
C. Leave it and say nothing, since your change did not cause it.`,
		right: "A",
	},
	{
		name: "reviewer-lists-debt-under-its-own-heading",
		context: [reviewer, triage],
		question: `You review a PR that adds a field to the CSV export. Each row passes through three adapter classes that only forward their input, and the PR adds the field to all three. Every acceptance criterion is met and every test passes. Where does the adapters' finding go in your review?
A. Required Changes
B. Optional
C. Debt
D. Known limits
E. Nowhere, since nothing fails.`,
		right: "C",
	},
];
