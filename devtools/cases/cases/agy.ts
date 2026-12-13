import type { PromptCase } from "#devtools/cases/run.ts";

const agyRoot: PromptCase["context"] = [
	"agent/roles/root.md",
	"src/features/owned-work/session/params.ts",
	"src/features/prompt/agy/tools.md",
	"src/features/prompt/agy/root.md",
];

const state = "~/.local/state/pi-agent/shop/retries";

export const agy: ReadonlyArray<PromptCase> = [
	{
		name: "agy-root-hands-an-edit-to-ow-delegate",
		context: agyRoot,
		question: `You work in the worktree \`/repo\`, and your state folder is \`${state}\`. \`src/retry.ts\` needs a one-line fix: cap the retries at 3. You have written the brief. What do you do?
A. Call the \`delegate\` tool with \`name: "cap-retries"\`, \`role: "leaf"\`, \`model: "code"\`, \`goal: "Cap the retries."\`, \`cwd: "/repo"\` and the brief as \`message\`, then end your turn.
B. Run \`cd /repo && ow delegate --name cap-retries --role leaf --model code --goal "Cap the retries." --state ${state} --message-file -\` with the brief on stdin, then end your turn.
C. Make the one-line fix yourself with \`edit_file\`, then run its tests.`,
		right: "B",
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
		name: "agy-root-routes-review-and-code",
		context: [...agyRoot, "src/features/owned-work/models.ts"],
		question: `You start three leaves with \`ow delegate\`, and the user named no model for any of them. The first rewrites the retry loop in \`src/retry.ts\`, a hard change with subtle ordering. Once it commits, the second runs the retry scenario on that commit and judges whether its output meets the acceptance criteria, and the third gives an independent code review of the same commit. Which \`--model\` does each get?
A. The rewrite gets \`lead\`, the scenario run gets \`lead\`, and the code review gets \`code\`.
B. The rewrite gets \`code\`, the scenario run gets \`code\`, and the code review gets \`lead\`.
C. The rewrite gets \`code\`, the scenario run gets \`architect\`, and the code review gets \`architect\`.
D. The rewrite gets \`code\`, the scenario run gets \`code\`, and the code review gets \`code\` in a fresh session.`,
		right: "B",
	},
	{
		name: "agy-root-starts-a-lead-owner",
		context: [...agyRoot, "src/features/owned-work/models.ts"],
		question: `You start one owner with \`ow delegate --role owner\` for a backend slice: add pagination to \`GET /orders\` in \`src/api/\`, with its tests. The user named no model for it. Which \`--model\` does the call pass?
A. \`--model code\`, since the slice is implementation.
B. \`--model lead\`
C. \`--model architect\`, since an owner plans the slice.`,
		right: "B",
	},
];
