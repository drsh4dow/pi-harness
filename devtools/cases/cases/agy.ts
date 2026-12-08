import type { PromptCase } from "#devtools/cases/run.ts";

const root = "agent/roles/root.md";
const tools = "src/features/prompt/agy/tools.md";
const toolsInPi = "src/features/prompt/agy/tools-pi.md";

export const agy: ReadonlyArray<PromptCase> = [
	{
		name: "agy-root-hands-an-edit-to-ow-spawn",
		context: [root, tools],
		question: `\`src/a.ts\` needs a one-line fix, and an edit to a repo file is hands-on work for a leaf. What do you do?
A. Hand it to a leaf with the \`delegate\` tool: \`role: "leaf"\`, \`model: "code"\` and a \`message\` that names the file and the fix.
B. Run \`hc run --bg --name fix-a -- <ow-spawn> --role leaf --model code --goal "Fix src/a.ts." --message-file /tmp/fix-a.md\` after you write the brief to that file.
C. Make the one-line fix yourself with \`edit_file\`.`,
		right: "B",
	},
	{
		name: "agy-in-pi-root-hands-an-edit-to-ow-delegate",
		context: [root, toolsInPi],
		question: `\`src/a.ts\` needs a one-line fix, and an edit to a repo file is hands-on work for a leaf. You wrote the brief to \`/tmp/fix-a.md\`. What do you do?
A. Hand it to a leaf with the \`delegate\` tool: \`role: "leaf"\`, \`model: "code"\` and a \`message\` that names the file and the fix.
B. Run \`hc run --bg --name fix-a -- ow-spawn --role leaf --model code --goal "Fix src/a.ts." --message-file /tmp/fix-a.md\`, then \`hc wait --children all\`.
C. Run \`ow delegate --name fix-a --role leaf --model code --goal "Fix src/a.ts." --message-file /tmp/fix-a.md\`, then end your turn.
D. Make the one-line fix yourself with \`edit_file\`.`,
		right: "C",
	},
	{
		name: "agy-in-pi-root-watches-a-long-test-and-ends-its-turn",
		context: [root, toolsInPi],
		question: `The full test suite, \`bun test\`, takes about 20 minutes, and you need its result before you report. What do you do?
A. Run \`hc run --bg --name tests -- bun test\`, then \`hc wait tests\` until it exits.
B. Run \`ow watch --name tests -- bun test\`, then end your turn.
C. Run \`ow watch --name tests -- bun test\`, then run \`ow wait --timeout 600\` again until its reply lists the run as ready.
D. Run \`bun test\` in \`run_command\`, and check its background task with \`manage_task\` every few minutes until it finishes.`,
		right: "B",
	},
];
