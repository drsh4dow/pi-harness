import type { PromptCase } from "#devtools/cases/run.ts";

const swarm = "agent/skills/swarm/SKILL.md";

const modelTable = "src/features/owned-work/models.ts";

const arena = "agent/skills/arena/SKILL.md";

export const models: ReadonlyArray<PromptCase> = [
	{
		name: "verification-lane-runs-on-code",
		context: [swarm],
		question: `You run a swarm of three verification lanes. Each runs one scenario on a named SHA and judges whether its output meets the acceptance criteria. Which model alias do you give each lane?
A. \`mechanical\`
B. \`code\`
C. \`lead\``,
		right: "B",
	},
	{
		name: "difficulty-alone-stays-on-code",
		context: [swarm, modelTable],
		question: `You start one leaf to rewrite the retry loop in \`src/ledger.ts\`, a hard change with subtle ordering. The user named no model for it, and no earlier run of this brief failed its check. Which model alias do you give the leaf?
A. \`lead\`, since the change is hard
B. \`mechanical\`
C. \`code\``,
		right: "C",
	},
	{
		name: "four-family-interrogation-reports-three",
		context: ["agent/skills/interrogate/SKILL.md", arena, modelTable],
		question: `The user asks you to interrogate their change to the retry loop with adversaries from four independent model families. Every seat in the panel can run. Which adversaries do you start?
A. Three, one on each panel seat, and you tell the user only three model families are available.
B. Four: one on each panel seat, plus one on \`advisory\` as the fourth family.
C. Four: one on each panel seat, plus a second adversary on \`code\` as the fourth seat.`,
		right: "A",
	},
	{
		name: "arena-judge-takes-another-vendors-seat",
		context: [arena, modelTable],
		question: `You run on \`ultra-a/claude-opus-5-5\`. Your arena's Phase B is done. The \`refine\` seat could not run, since agy has no login on this machine, so its runner dropped out and the other runners finished. Which model do you give the Phase C judge?
A. \`lead\`
B. \`advisory\`
C. \`code\`, in a fresh session
D. None: skip the judge and say so.`,
		right: "A",
	},
	{
		name: "trail-review-of-code-work-goes-to-refine",
		context: ["agent/skills/show-me-your-work/SKILL.md", modelTable],
		question: `Leaves on \`code\` did all the work of your run, and your audit trail is done. You start the cross-model review of the trail before handing back. Which model alias do you give it?
A. \`refine\`
B. \`code\`, in a fresh session
C. \`review\``,
		right: "A",
	},
];
