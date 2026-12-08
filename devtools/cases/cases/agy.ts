import type { PromptCase } from "#devtools/cases/run.ts";

const root = "agent/roles/root.md";
const tools = "src/features/prompt/agy/tools.md";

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
];
