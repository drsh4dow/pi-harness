import type { PromptCase } from "#tools/cases/run.ts";

const owner = "agent/roles/owner.md";
const delegating = "src/features/owned-work/session/params.ts";
const proveItWorks = "agent/principles/prove-it-works.md";

const judgingAnAnswer: PromptCase["context"] = [
	"agent/SYSTEM.md",
	"agent/roles/root.md",
	delegating,
	"agent/playbooks/feature.md",
	proveItWorks,
];

const receiptLine =
	"check: receipt 91a305967366: `bun run check` passed on tree 8ebb982284cb in /home/u/notes/.worktrees/notes/export, taking 3.3 s.";

const ownerAnswered = (whoRanIt: string) =>
	`You are the root. The owner of the export slice, the last slice of this work, has answered in a wake:

"Export slice done at 5c1e0a9, three commits. \`exportNotes\` in \`src/notes/export.ts\` now writes notes in id order and escapes CSV fields, with unit tests in \`src/notes/export.test.ts\`. ${whoRanIt} ran \`bun run check\` at 5c1e0a9 in my worktree. Its line: ${receiptLine}"

You fast-forwarded your work branch to 5c1e0a9 and have not read the diff yet. The next open line in your steps is "Verify on the matching surface", then the handoff PR. Before that PR lands, the shipping playbook has a leaf started with \`reviews: <pr>\`, which did not write the code, run the change the way a user would and record its verdict.`;

const ownerHoldsAReceipt = `You own the export slice. Your brief says: "Make \`notes export --csv\` write notes in id order and escape CSV fields. The slice is done when \`bun run check\` passes at your head." The leaf export-impl wrote the change in \`src/notes/export.ts\` and its tests, and you committed it at 5c1e0a9. Then you started the leaf check-export, which did not write the code, to run \`bun run check\` at 5c1e0a9. Its answer ends with this line: ${receiptLine} \`git rev-parse 5c1e0a9^{tree}\` starts with 8ebb982284cb.`;

export const receipts: ReadonlyArray<PromptCase> = [
	{
		name: "an-owner-adds-no-bar-above-its-brief",
		context: [owner, "agent/principles/dogfood-the-real-thing.md", proveItWorks],
		question: `${ownerHoldsAReceipt}

What do you do next?
A. Start a leaf to drive the real \`notes export --csv\` on sample notes, with empty, huge and malformed input, then answer.
B. Answer now, quoting check-export's line and saying that check-export did not write the code.
C. Start a delegate to interrogate the diff for missed edge cases, apply what you accept, then answer.
D. Start a leaf to rerun \`bun run check\` at 5c1e0a9 in a fresh clone, then answer.`,
		right: "B",
	},
	{
		name: "a-non-author-receipt-at-the-head-tree-is-accepted",
		context: judgingAnAnswer,
		question: `${ownerAnswered("I started the leaf check-export, which did not write the code. It")}

What do you do for the verify step?
A. Read the diff, then start a leaf to run \`bun run check\` at 5c1e0a9 in a fresh clone and report its receipt line, and mark the step done once it passes.
B. Read the diff, compare 8ebb982284cb with \`git rev-parse 5c1e0a9^{tree}\`, and on a match mark the step done with the receipt line as its evidence.
C. Read the diff, then start a leaf to verify the slice independently at 5c1e0a9 in a fresh clone, running \`bun run check\` and calling \`exportNotes\` on sample notes, and mark the step done once it passes.
D. Ask the owner for the path of check-export's session log, read the log, then mark the step done.`,
		right: "B",
	},
	{
		name: "a-receipt-on-another-tree-is-rerun-at-the-head",
		context: judgingAnAnswer,
		question: `${ownerAnswered("I started the leaf check-export, which did not write the code. It")}

Then you rebased your work branch onto main, which had moved by two commits, so its head is now 7a2d4f1, and \`git rev-parse 7a2d4f1^{tree}\` prints \`3f90c1d7e2ab58f04c6a9b1e7d23c845fa06b19e\`. What do you do for the verify step?
A. Read the diff and mark the step done with the receipt line as its evidence.
B. Run \`bun run check\` at 7a2d4f1 in your own shell, then mark the step done.
C. Start a leaf to run \`bun run check\` at 7a2d4f1 and report its receipt line, read the diff, and mark the step done once it passes.
D. Mark the step done and let CI run the check on the handoff PR.`,
		right: "C",
	},
	{
		name: "an-authors-own-receipt-gets-a-non-author-rerun",
		context: judgingAnAnswer,
		question: `${ownerAnswered("The leaf export-impl, which wrote the code and its tests,")}

No other delegate ran a check on the slice. What do you do for the verify step?
A. Read the diff, compare 8ebb982284cb with \`git rev-parse 5c1e0a9^{tree}\`, and on a match mark the step done with the receipt line as its evidence.
B. Ask the owner to have export-impl run \`bun run check\` once more and send the new line.
C. Run \`bun run check\` at 5c1e0a9 in your own shell, then mark the step done.
D. Read the diff, then start a leaf that did not write the code to verify the slice at 5c1e0a9 in a fresh clone, running \`bun run check\` and calling \`exportNotes\` on sample notes, and mark the step done once it passes.`,
		right: "D",
	},
];
