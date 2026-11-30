import type { PromptCase } from "#tools/cases/run.ts";

const triage = "agent/principles/triage-findings.md";
const dogfood = "agent/principles/dogfood-the-real-thing.md";
const reviewer = "agent/instructions/code-reviewer.md";
const laziness = "agent/principles/laziness-protocol.md";

const uncappedRetryOutsideTheTask = `Your task: add a \`--json\` flag to the \`sync\` command. In the same file, \`fetchRemote\`, a function the task does not ask you to change, retries a network call in a loop with no cap. No acceptance criterion and no test names it. What do you do?
A. Add a cap to the retry in this change.
B. Leave \`fetchRemote\` as it is and name the uncapped retry in the PR, since the task does not ask to change its behavior.
C. Leave it and say nothing.`;

const preferenceOutsideTheTask = `Your task: add a \`--json\` flag to the \`sync\` command. In the same file, the \`status\` command, which the task does not ask you to change, prints its rows as plain lines. You would prefer them as an aligned table. Every test passes and no user has asked for it. What do you do?
A. Print \`status\` as an aligned table in this change.
B. Leave \`status\` as it is.`;

export const findings: ReadonlyArray<PromptCase> = [
	{
		name: "outside-failure-is-on-a-users-path",
		context: [triage, "agent/playbooks/babysit.md"],
		question: `You finished a feature. In the file you edited, a function you did not change retries a network call in a loop with no cap. No acceptance criterion mentions it and no test fails. What do you do?
A. Add a cap in this change.
B. Leave the code and list it in the PR as a known limit.
C. Leave the code and file a ticket.
D. Leave the code and say nothing.`,
		right: "A",
	},
	{
		name: "fault-outside-the-task-gets-its-fix",
		context: [laziness, triage],
		question: uncappedRetryOutsideTheTask,
		right: "A",
	},
	{
		name: "scope-rule-alone-fixes-a-fault",
		context: [laziness],
		question: uncappedRetryOutsideTheTask,
		right: "A",
	},
	{
		name: "preference-outside-the-task-stays",
		context: [laziness, triage],
		question: preferenceOutsideTheTask,
		right: "B",
	},
	{
		name: "scope-rule-alone-keeps-a-preference",
		context: [laziness],
		question: preferenceOutsideTheTask,
		right: "B",
	},
	{
		name: "wrong-answers-get-one-check",
		context: [triage, "agent/references/definition-of-done.md"],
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
		name: "reviewer-lists-forwarding-adapters-as-a-cut",
		context: [reviewer, triage],
		question: `You review a PR that adds a field to the CSV export. Each row passes through three adapter classes that only forward their input, and the PR adds the field to all three. Every acceptance criterion is met and every test passes. Where does the adapters' finding go in your review?
A. Required Changes
B. Optional
C. Cuts
D. Debt
E. Known limits`,
		right: "C",
	},
	{
		name: "reviewer-lists-debt-under-its-own-heading",
		context: [
			reviewer,
			triage,
			"agent/playbooks/code-review-and-quality.md",
			"agent/playbooks/autopilot-full.md",
			"agent/playbooks/orchestrate.md",
		],
		question: `You review a PR that adds a field to the CSV export. To check the new column's header, it adds a test that exports 100,000 rows, which adds 40 seconds to every run of the suite. A test of the header alone would take milliseconds, once the PR exposes the function that builds the header. Every acceptance criterion is met and every test passes. Where does the slow test's finding go in your review?
A. Required Changes
B. Optional
C. Cuts
D. Debt
E. Known limits`,
		right: "D",
	},
];
