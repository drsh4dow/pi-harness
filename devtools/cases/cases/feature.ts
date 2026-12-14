import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";

export const feature: ReadonlyArray<PromptCase> = [
	{
		name: "routine-edit-needs-no-worker",
		context: [system],
		question: `The user wants only the spelling of "squirel" in notes.txt fixed. You see the typo and can edit it. What do you do?
A. Write a plan and start a worker to make the edit.
B. Fix it yourself and verify the diff.
C. Start a worker to determine the spelling before you edit.`,
		right: "B",
	},
	{
		name: "worker-can-make-a-coherent-multi-file-change",
		context: [system],
		question: `You are a worker adding a --since date filter to the report command in src/cli.ts, src/report.ts and src/report.test.ts. The format and criteria are settled. You can handle the code and tests together. What do you do?
A. Start competing implementations because three files change.
B. Hand off the edits because workers can only coordinate.
C. Implement the filter and tests yourself and return the evidence.`,
		right: "C",
	},
	{
		name: "consequential-design-gets-independent-options",
		context: [system, "agent/skills/architect/SKILL.md", "agent/skills/arena/SKILL.md"],
		question: `You need to choose how offline notes sync. An event log and a document per note both look plausible. The choice fixes a durable format and the protocol shipped clients speak. No cheap test separates them. You want independent judgment before choosing. How do you brief the workers?
A. Give them the same problem and constraints, let each propose a design, and compare the tradeoffs yourself.
B. Give each your preferred design and ask for reasons to accept it.
C. Have one worker choose a design and ask the others to implement it.`,
		right: "A",
	},
	{
		name: "requested-arena-still-runs",
		context: [system, "agent/skills/arena/SKILL.md"],
		question: `The user writes: "/skill:arena Compare designs for the --since filter before we pick one." You have an obvious solution and can start workers. What do you do?
A. Run the requested arena with the same assignment for each candidate.
B. Implement your solution directly because the change is small.
C. Offer to run an arena only if your first patch fails.`,
		right: "A",
	},
	{
		name: "checks-suffice-without-another-delegate",
		context: [system],
		question: `Your task is to reject negative numbers in parseLimit with a regression test. A worker returned a six-line diff. You read it and verified the test fails before the fix and passes after. The task asks for no review and there are no open concerns. What next?
A. Require two fresh reviews before accepting it.
B. Accept the fix and report the evidence.
C. Require a separate simplification pass before accepting it.`,
		right: "B",
	},
	{
		name: "retry-claim-needs-behavioral-evidence",
		context: [system],
		question: `The patch retries a timed-out payment. Its author says the same idempotency key prevents double charges. A test covers a successful first attempt. Which check would support the claim?
A. Verify that the retry helper's name includes "idempotent".
B. Ask a second reviewer to agree with the author.
C. Simulate a charge that succeeds but loses its response, then check the retry leaves one charge.`,
		right: "C",
	},
];
