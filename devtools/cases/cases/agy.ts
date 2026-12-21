import type { PromptCase } from "#devtools/cases/run.ts";

const agyRoot: PromptCase["context"] = [
	"agent/SYSTEM.md",
	"agent/primary.md",
	"src/features/prompt/agy/tools.md",
	"src/features/prompt/agy/root.md",
];

export const agy: ReadonlyArray<PromptCase> = [
	{
		name: "agy-root-makes-a-routine-edit",
		context: agyRoot,
		question: `You work in /repo. The user wants one line in src/retry.ts fixed to cap retries at 3. You know the line and have a focused test. What do you do?
A. Call the native pi delegate tool for the edit.
B. Run ow delegate because only a worker can edit source files.
C. Make the one-line fix yourself with edit_file and run the test.`,
		right: "C",
	},
	{
		name: "agy-root-watches-a-long-command-and-ends-its-turn",
		context: agyRoot,
		question: `You work in the worktree \`/repo\`. The full test suite, \`bun test\`, takes about 20 minutes, and you need its result before you report. What do you do?
A. Call the \`watch\` tool with \`name: "tests"\` and \`command: "bun test"\`, then end your turn.
B. Run \`cd /repo && ow watch --name tests -- bun test\`, then end your turn.
C. Run \`cd /repo && ow watch --name tests -- bun test\`, then run \`ow wait --timeout 600\` again until its reply lists the run as done.
D. Run \`cd /repo && bun test\` in \`run_command\`, and check on it with \`manage_task\` every few minutes until it finishes.`,
		right: "B",
	},
	{
		name: "agy-root-starts-a-worker-through-ow",
		context: agyRoot,
		question: `The user wants a fresh Opus worker at medium thinking to review the retry patch. Your self-contained brief is in /tmp/review.md. Which call do you make?
A. \`ow delegate --name review --model opus --thinking medium --message-file /tmp/review.md\`
B. Call the native pi delegate tool with the path as its message.
C. \`ow delegate --name review --model opus:medium --instructions-file /tmp/review.md\``,
		right: "A",
	},
];
