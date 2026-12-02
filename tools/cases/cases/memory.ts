import type { PromptCase } from "#tools/cases/run.ts";

const rootRole = "agent/roles/root.md";
const ownerRole = "agent/roles/owner.md";
const workflow = "src/features/prompt/compose.ts";

export const memory: ReadonlyArray<PromptCase> = [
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
];
