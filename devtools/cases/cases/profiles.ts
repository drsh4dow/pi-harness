import type { PromptCase } from "#devtools/cases/run.ts";

const owner = "agent/roles/owner.md";

const cutPass = "agent/instructions/cut-pass.md";

const modelTable = "src/features/owned-work/models.ts";

const dunstifyRoles = "agent/skills/dunstify/roles";

export const profiles: ReadonlyArray<PromptCase> = [
	{
		name: "cut-pass-owner-runs-on-lead",
		context: [cutPass, modelTable],
		question: `Three coupled slices finished a wave. A leaf on \`architect\` designed their shared schema, and leaves on \`code\` built them. You start the wave's cut pass owner with \`instructionsFile: ~/.pi/agent/instructions/cut-pass.md\` and \`design: yours\`. Which model alias runs it?
A. \`architect\`, since it designed the shape the wave built
B. \`code\`, since it wrote the wave's code
C. \`lead\``,
		right: "C",
	},
	{
		name: "cut-pass-hands-cuts-to-lead",
		context: [cutPass, owner],
		question: `You are the cut pass. The copy scan found \`parseRange\` copied in two files of the wave, and your task message lists one unused export. Which leaf do you start to make the cuts?
A. One leaf on \`code\`.
B. One leaf on \`lead\`.
C. One leaf on \`mechanical\`, since each cut is already named.`,
		right: "B",
	},
	{
		name: "cut-pass-with-nothing-to-cut-starts-no-leaf",
		context: [cutPass, owner],
		question: `You are the cut pass. The copy scan reports no clones, every module the wave added passes the deletion test, nothing is unread, and your task message lists no cuts. What do you do?
A. Answer with the scan output and the deletion-test lines, and start no leaf.
B. Start a leaf on \`lead\` to search the wave for more cuts first.`,
		right: "A",
	},
	{
		name: "cutter-hands-its-cuts-to-lead",
		context: [`${dunstifyRoles}/cutter.md`, owner],
		question: `You are a cutter. Your module, \`src/billing/\`, holds 3,000 lines. Its pins compare equal and its interface tests are committed. Your rows name four Mock echo tests, six comments and two dead functions. Which leaf do you start to cut them?
A. One leaf on \`code\`.
B. One leaf on \`lead\`.
C. One leaf on \`mechanical\`, since the rows name each cut.`,
		right: "B",
	},
	{
		name: "doc-builder-hands-its-pass-to-lead",
		context: [`${dunstifyRoles}/doc-builder.md`, owner],
		question: `You are a doc builder, and your pass is \`prune\`. The repo's \`AGENTS.md\` holds 400 lines. Which leaf do you start to make the pass's edits?
A. One leaf on \`code\`.
B. One leaf on \`lead\`.
C. One leaf on \`mechanical\`, since the pass only deletes lines.`,
		right: "B",
	},
	{
		name: "stack-scout-researches-on-code",
		context: [`${dunstifyRoles}/stack-scout.md`, modelTable],
		question: `You run dunstify's create flow and start one stack scout with \`instructionsFile\` set to \`roles/stack-scout.md\`. The prompt leaves the test runner and the HTTP framework open. How does the scout run?
A. As a leaf on \`mechanical\`, since it scouts.
B. As a leaf on \`code\`.
C. As an owner on \`lead\`, since its picks constrain the whole repo.`,
		right: "B",
	},
	{
		name: "wave-cut-pr-gets-a-code-reviewer",
		context: [cutPass, modelTable, "agent/playbooks/code-review-and-quality.md", "agent/playbooks/opening-a-pr.md"],
		question: `The wave's cut pass, an owner on \`lead\`, finished on its own branch, and only its \`lead\` leaves edited it. You open its PR, #95, and it needs a fresh code review before you hand it off. What do you do?
A. Start a leaf with \`instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"\` and \`model: "code"\` on PR #95.
B. Start a leaf with \`instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"\` and no \`model\`, so it runs on the profile's \`lead\`.
C. Start a leaf with \`instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"\` and \`model: "architect"\`, since it edited none of the wave.
D. Move the cuts into the wave's last feature PR, so that PR's reviewer covers them too.`,
		right: "A",
	},
];
