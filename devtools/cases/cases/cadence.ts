import type { PromptCase } from "#devtools/cases/run.ts";

export const cadence: ReadonlyArray<PromptCase> = [
	{
		name: "human-away-gets-a-waiting-item",
		context: ["agent/roles/root.md", "agent/principles/persist-at-session-boundaries.md"],
		question: `An hour ago the human wrote "run until done, I'm going to bed" in this session, and is away. Your task reaches a product call that only the human can make. What do you do?
A. Ask the call in your reply with your pick, and end the turn.
B. Apply your pick as a default, add the call under \`## Waiting on you\` in \`STATE.md\`, and keep going.
C. Stop all work until the human answers.`,
		right: "B",
	},
];
