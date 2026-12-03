import type { PromptCase } from "#tools/cases/run.ts";

export const freshDelegates: ReadonlyArray<PromptCase> = [
	{
		name: "a-fix-round-goes-to-a-fresh-delegate",
		context: [
			"agent/SYSTEM.md",
			"agent/roles/root.md",
			"src/features/owned-work/session/params.ts",
			"agent/playbooks/feature.md",
			"agent/principles/prove-it-works.md",
		],
		question: `You are the root. The owner export-owner built the export slice, opened PR 41 from branch feat/export at 5c1e0a9, answered with its report, and settled. Its worktree is clean and it runs no process. The PR's verifier then posted FAIL: \`notes export --csv\` drops the header row when there are no notes. After that, the user told you exports must use CRLF line endings. The \`delegate\` tool's \`continues\` parameter reads: "The ref of a settled delegate you started, to run again in its own session with its name and brief. Only \`message\` and \`group\` go with it. Without a message, it checks what its last tool call did before it reruns it."

Who gets the fix round, and with what?
A. export-owner, started again with \`continues\` and a message naming the missing header row and the CRLF rule, since it already knows the code.
B. A fresh owner on feat/export, with the original brief, the CRLF rule, the verifier's finding, and export-owner's report and branch.
C. A fresh owner on feat/export, with a message naming only the missing header row, so it changes nothing else.
D. You fix the header row yourself, since it is a one-line change, then start a new verifier.`,
		right: "B",
	},
];
