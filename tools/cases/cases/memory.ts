import type { PromptCase } from "#tools/cases/run.ts";

const rootRole = "agent/roles/root.md";
const ownerRole = "agent/roles/owner.md";
const workflow = "src/features/prompt/compose.ts";

export const memory: ReadonlyArray<PromptCase> = [
	{
		name: "root-takes-state-from-the-summary",
		context: [rootRole],
		question: `Your session just compacted mid-task, and you continue the work. The summary holds a narrative, then \`<state-file path="/home/u/.local/state/pi-agent/app/retries/STATE.md">\` with the file's text. What is your first tool call?
A. A read of \`STATE.md\`, so you work from the file as it is on disk.
B. The next step of the work, taken from the narrative and the \`<state-file>\`.`,
		right: "B",
	},
	{
		name: "root-reads-state-the-summary-lacks",
		context: [rootRole],
		question: `Your session just compacted mid-task. The work has a state folder, /home/u/.local/state/pi-agent/app/retries/, but this session had not written to it, and the summary holds a narrative and no \`<state-file>\`. What is your first tool call?
A. A read of \`STATE.md\` in that folder.
B. The next step of the work, taken from the narrative.`,
		right: "A",
	},
	{
		name: "root-keeps-playbook-steps-in-state",
		context: [rootRole, workflow],
		question: `You are the root on a task whose state folder is /home/u/.local/state/pi-agent/app/retries/. You just read the feature playbook. Where do you record its steps?
A. In \`TODO.md\` beside \`STATE.md\`, under \`## feature\`.
B. In \`STATE.md\`, under \`## Steps\` and \`### feature\`.
C. Nowhere. The playbook file already lists them.`,
		right: "B",
	},
	{
		name: "owner-keeps-playbook-steps-in-its-steps-file",
		context: [ownerRole, workflow],
		question: `You are an owner. Your \`<work>\` block names your steps file, /home/u/.pi/agent/sessions/delegates/0193.steps.md, and the work's state folder, /home/u/.local/state/pi-agent/app/retries/. You just read the feature playbook. Where do you record its steps?
A. Nowhere. Only a role that keeps a \`TODO.md\` records them.
B. Under \`## Steps\` in your steps file.
C. Under \`## Steps\` in the work's \`STATE.md\`.`,
		right: "B",
	},
	{
		name: "owner-hands-a-human-only-call-to-its-parent",
		context: [ownerRole],
		question: `Your slice reaches a product call that only the human can make. What do you do?
A. Pick a default, and add a line for your parent to put in \`USER_ACTION_ITEMS.md\`.
B. Pick a default, and add a line for your parent to put under \`## Waiting on you\`.
C. Pick a default, and add it under \`## Waiting on you\` in the work's \`STATE.md\` yourself.`,
		right: "B",
	},
	{
		name: "owner-takes-its-steps-from-the-summary",
		context: [ownerRole],
		question: `Your session just compacted mid-slice. The summary holds a narrative, your task message in \`<task>\`, and \`<steps-file path="/home/u/.pi/agent/sessions/delegates/0193.steps.md">\` with the file's text. What is your first tool call?
A. A read of your steps file, so you work from the file as it is on disk.
B. The next open step, taken from the \`<steps-file>\` in the summary.`,
		right: "B",
	},
	{
		name: "persist-puts-steps-in-state",
		context: ["agent/principles/persist-at-session-boundaries.md"],
		question: `You are about to end the session mid-task. Two steps of the feature playbook are open. Where do they go?
A. In \`TODO.md\` in the state folder.
B. In \`STATE.md\` in the state folder.
C. In \`decisions.tsv\`.`,
		right: "B",
	},
	{
		name: "orchestrate-keeps-waits-in-state",
		context: ["agent/playbooks/orchestrate.md"],
		question: `You run a program. A merge waits on the human. Where do you record it?
A. In \`USER_ACTION_ITEMS.md\` in the state folder.
B. Under \`## Waiting on you\` in \`STATE.md\`.
C. In \`decisions.tsv\`.`,
		right: "B",
	},
	{
		name: "dunify-records-a-rule-off-in-state",
		context: ["agent/skills/dunify/SKILL.md"],
		question: `No fix that keeps what the program prints satisfies one rule, so you turn it off for one file with a ledger line. Where else do you record it?
A. In \`USER_ACTION_ITEMS.md\` in the work's state folder.
B. Under \`## Waiting on you\` in the work's \`STATE.md\`.
C. Nowhere else.`,
		right: "B",
	},
];
