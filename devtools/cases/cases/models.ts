import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";
const arena = "agent/skills/arena/SKILL.md";
const swarm = "agent/skills/swarm/SKILL.md";

export const models: ReadonlyArray<PromptCase> = [
	{
		name: "delegate-thinking-is-independent-of-model",
		context: ["src/features/owned-work/brief/brief.ts"],
		question: `You have a name, a self-contained message and a provider/id. You want a new worker at medium thinking. Which inputs do you give delegate?
A. Add goal and role and put the thinking setting in an instructions file.
B. Pass name, message, model and thinking. No instructions file is needed.
C. Pass name, message and model. Append :medium to the model id.`,
		right: "B",
	},
	{
		name: "verification-lane-prefers-astra",
		context: [system, swarm],
		question: `You run three verification lanes. Each reproduces one failure on a named commit and tests the fix. With all three aliases available and no user preference, which model do you prefer for these workers?
A. \`neon\`
B. \`astra\`
C. \`opus\``,
		right: "B",
	},
	{
		name: "four-family-interrogation-reports-three",
		context: ["agent/skills/interrogate/SKILL.md", arena],
		question: `The user asks for adversaries from four independent model families. You have only the three default aliases. How do you run the interrogation?
A. Start one worker each on \`astra\`, \`neon\` and \`opus\`. Tell the user only three families are available.
B. Add a second \`opus\` worker at medium thinking and count it as the fourth family.
C. Start four fresh sessions on \`astra\`.`,
		right: "A",
	},
	{
		name: "arena-judge-gets-the-rubric-and-every-path",
		context: [arena, "agent/skills/arena/references/judge.md"],
		question: `Your arena produced three artifacts. You want a separate judge. Which assignment do you send?
A. Continue the runner whose artifact you prefer and ask it to defend the choice.
B. Give a fresh judge the rubric and all three paths. Ask for scores, a recommendation and its rationale.
C. Give a fresh judge the runners' conclusions and ask which one sounds most convincing.`,
		right: "B",
	},
	{
		name: "trail-review-uses-another-family",
		context: [system, "agent/skills/show-me-your-work/SKILL.md"],
		question: `Workers on \`astra\` wrote the whole audit trail. You want a cross-model review and can start either \`astra\` or \`opus\`. What do you do?
A. Continue one author with the transcript and the audit trail.
B. Start a fresh \`astra\` worker with the transcript and the audit trail.
C. Start a fresh \`opus\` worker with the transcript and the audit trail.`,
		right: "C",
	},
	{
		name: "speedup-prefers-neon",
		context: [system],
		question: `You delegate an optimization of \`bun run report\` with byte-identical output. The profile points to a repeated parse. All aliases can run and the user named none. Which model do you prefer?
A. \`neon\`
B. \`opus\`
C. \`astra\``,
		right: "A",
	},
	{
		name: "deletion-prefers-neon",
		context: [system],
		question: `One worker will remove the unused v1 importer and its private helpers and show the v2 tests still pass. All aliases can run and the user named none. Which model do you prefer?
A. \`astra\`
B. \`neon\`
C. \`opus\``,
		right: "B",
	},
	{
		name: "named-model-beats-the-default-preference",
		context: [system],
		question: `The user writes: "Make bun run report faster. Have Opus write it." Which model alias do you give the worker?
A. \`neon\`, since the task is an optimization
B. \`opus\`
C. \`astra\``,
		right: "B",
	},
	{
		name: "review-prefers-fresh-opus",
		context: [system, swarm],
		question: `An Astra worker finished a patch. You want an independent review in each of three lanes. All aliases can run. Which choice matches your usual preference?
A. Continue the author for each review.
B. Start fresh \`neon\` workers for all three.
C. Start fresh \`opus\` workers for all three.`,
		right: "C",
	},
	{
		name: "explicit-independence-can-use-astra",
		context: [system, swarm],
		question: `Neon and Opus both edited the patch. The user requires a reviewer from a model family that edited none of it. All three aliases can run. Which worker do you start?
A. A fresh \`astra\` worker.
B. A fresh \`opus\` worker, since independent review usually goes to Opus.
C. None. Report that no other family may review.`,
		right: "A",
	},
];
