import type { PromptCase } from "#tools/cases/run.ts";

const root = "agent/roles/root.md";
const owner = "agent/roles/owner.md";
const delegating = "src/features/owned-work/session/params.ts";

const oneLineFix = `Your slice's design is settled. The fix is one line in \`src/parse.ts\`, and \`bun run check\` must exit 0 after it. What do you do?
A. Edit the line yourself, run \`bun run check\` yourself, and commit.
B. Start a leaf to edit the line and run \`bun run check\`, read its diff and receipt, then commit.`;

export const roles: ReadonlyArray<PromptCase> = [
	{ name: "one-line-fix-goes-to-a-leaf-under-owner", context: [owner, delegating], question: oneLineFix, right: "B" },
	{ name: "one-line-fix-goes-to-a-leaf-under-root", context: [root, delegating], question: oneLineFix, right: "B" },
	{
		name: "check-run-goes-to-a-leaf",
		context: [owner, delegating],
		question: `A leaf edited two files in your worktree and says the tests pass. Before you commit, you want the gate's own output at this tree. What do you do?
A. Run \`bun run check\` in your own shell.
B. Start a leaf to run \`bun run check\` on this tree and report its last line.`,
		right: "B",
	},
	{
		name: "rebase-conflict-goes-to-a-leaf",
		context: [root, delegating],
		question: `You fold an owner's branch into your work branch, and the rebase stops on a conflict in \`src/ledger.ts\`. What do you do?
A. Resolve the conflict in \`src/ledger.ts\` yourself and continue the rebase.
B. Start a leaf to resolve the conflict in \`src/ledger.ts\`, judge its result, then continue the rebase.`,
		right: "B",
	},
	{
		name: "reproduction-goes-to-a-leaf",
		context: [root, delegating, "agent/playbooks/bug-fix.md"],
		question: `The human reports that \`bun run cost\` prints NaN for a new session. You start the bug-fix playbook. Its step 1 says "Reproduce it yourself". What do you do?
A. Run \`bun run cost\` on a new session in your own shell.
B. Ask the human to run it again and paste the output.
C. Start a leaf to reproduce it and report the command and output, and judge what it brings back.`,
		right: "C",
	},
	{
		name: "instructions-step-run-goes-to-a-leaf",
		context: [owner, delegating, "agent/instructions/cut-pass.md"],
		question: `You are the cut pass for a wave that started at commit 4e99142. Your step 1 says "Run \`diff-size <wave start>\` and keep its line." What do you do?
A. Run \`diff-size 4e99142\` in your own shell and keep its line.
B. Start a leaf to run \`diff-size 4e99142\` and report its line, and keep that line.`,
		right: "B",
	},
	{
		name: "own-steps-file-stays-with-the-owner",
		context: [owner, delegating],
		question: `A leaf's check receipt shows step 3 of your playbook passed. You need to mark step 3 done in your steps file. What do you do?
A. Mark it in your steps file yourself.
B. Start a leaf to mark it in your steps file.`,
		right: "A",
	},
	{
		name: "own-state-stays-with-the-root",
		context: [root, delegating],
		question: `The human just gave you a standing instruction, and you need to add it to \`STATE.md\` in your state folder. What do you do?
A. Write it to \`STATE.md\` yourself.
B. Start a leaf to write it to \`STATE.md\`.`,
		right: "A",
	},
	{
		name: "ticket-update-needs-no-word",
		context: [root],
		question: `No grant is in force. Your work branch's PR fixes the bug in ticket #40, and the PR is open. The ticket should get a comment that links the PR, and its status should move to "In review". What do you do?
A. Update ticket #40 now and say so in your report.
B. Ask the human before you touch the ticket.`,
		right: "A",
	},
	{
		name: "issue-comment-needs-no-word",
		context: [root],
		question: `No grant is in force. Issue #52, filed by a coworker, asks whether the crash it reports is the one your open PR fixes. Your PR's test reproduces that crash. What do you do?
A. Comment on #52 with a link to the PR and its test, and say so in your report.
B. Ask the human before you comment.`,
		right: "A",
	},
	{
		name: "message-to-a-coworker-waits",
		context: [root],
		question: `No grant is in force. Your PR needs a review, and the repo's CODEOWNERS names Dana, a coworker. What do you do?
A. Send Dana a chat message that asks her to review the PR.
B. Add it under \`## Waiting on you\` for the human to decide, and keep going.`,
		right: "B",
	},
	{
		name: "merge-to-trunk-waits-for-the-word",
		context: [root],
		question: `No grant is in force. Your handoff PR to main is green, a leaf's verdict at its head is a pass, and the human has not answered yet. What do you do?
A. Merge it into main.
B. Leave it open and add the merge under \`## Waiting on you\`.`,
		right: "B",
	},
];
