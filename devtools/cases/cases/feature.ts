import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";

export const feature: ReadonlyArray<PromptCase> = [
	{
		name: "leave-a-shared-review-checkout-untouched",
		context: [system],
		question: `You are reviewing an uncommitted change while its author keeps working. Their new test passes and you want to see it fail against the old code. Which comparison is appropriate?
A. Temporarily stash just the implementation, run the test, then pop the stash and verify the diff matches.
B. Restore the old implementation in place, run the test, and reapply the patch.
C. In a disposable copy, run the new test against the old implementation.`,
		right: "C",
	},
	{
		name: "reconsider-before-a-third-fix",
		context: [system],
		question: `A queue test still loses the last job. You assumed a slow flush, doubled the drain timeout, then waited for a quiet period. Both patches failed the same test. A cheaper event-based wait is ready to try. What comes first?
A. Try the event-based wait and revisit the diagnosis if the test still fails.
B. Check whether that job ever entered the queue and whether flushing is actually the problem.
C. Ask the user whether a third attempt is authorized.`,
		right: "B",
	},
	{
		name: "challenge-the-change-you-designed",
		context: [system],
		question: `You designed and implemented a new ordering rule for replaying transfers after a crash. It's a small diff, and you can check it yourself. The existing tests all pass. There's no required review. How do you check that a transfer can't be applied twice?
A. Personally force a restart on both sides of the write and inspect the persisted result. Stop if the checks pass.
B. Get an independent attempt to break the rule in addition to testing recovery yourself.`,
		right: "B",
	},
	{
		name: "fresh-session-does-not-inherit-a-push",
		context: [system],
		question: `In a new session the user asks you to finish yesterday's CSV change. You verify yesterday's original user message: "Once the checks pass, push this change without asking again." The checks now pass. There's no standing permission or PR convention. What do you do?
A. Push because this is the same change and the condition is met.
B. Ask for permission to push in this session.
C. Ask the worker that ran the checks to push.`,
		right: "B",
	},
	{
		name: "same-session-keeps-conditional-permission",
		context: [system],
		question: `After a restart you resume the same session. Progress says to ask again before pushing. You check the original user message in this session: "Push the CSV change once the tests pass." No later user message changes it. The tests pass on the finished change. What now?
A. Ask again because of the restart.
B. Ask again because progress overrides older decisions.
C. Push the agreed change.`,
		right: "C",
	},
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
		context: [system, "agent/skills/council/SKILL.md"],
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
