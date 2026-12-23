import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";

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
		name: "unmatched-role-defaults-to-opus-high",
		context: [system, "agent/primary.md"],
		question: `A new worker's task matches no listed role. There is no user override, race arm or named workflow. Its profile defaults to opus medium. Which pair do you pass to delegate?
A. opus medium.
B. astra medium.
C. opus high.`,
		right: "C",
	},
	{
		name: "feature-and-refactor-use-the-default",
		context: [system, "agent/primary.md", "agent/playbooks/feature.md", "agent/playbooks/refactoring.md"],
		question: `You delegate an ordinary feature implementation and later an ordinary refactoring, neither in a panel. Which model and thinking do you pass?
A. opus high for the feature, astra medium for the refactoring.
B. opus high for both.
C. astra high for both.`,
		right: "B",
	},
	{
		name: "bug-fix-uses-the-default",
		context: [system, "agent/primary.md", "agent/playbooks/bug-fix.md"],
		question: `One worker must fix a subtle race in cache invalidation. Which pair do you pass?
A. opus high.
B. astra high.
C. neon high.`,
		right: "A",
	},
	{
		name: "shallow-result-may-raise-thinking",
		context: [system, "agent/primary.md"],
		question: `An opus high worker finished a design that missed two constraints stated in its brief. A fresh worker will redo it. The user set no level. May you pass opus xhigh?
A. Yes. The work calls for more thinking than the listed level.
B. No. The listed level holds for every retry.`,
		right: "A",
	},
	{
		name: "performance-implementation",
		context: [system, "agent/primary.md", "agent/playbooks/perf-issue.md"],
		question: `You delegate an optimization of bun run report with byte-identical output. The profile points to a repeated parse. Which pair do you use?
A. astra high.
B. neon high.
C. neon xhigh.`,
		right: "B",
	},
	{
		name: "hillclimb-implementation",
		context: [system, "agent/primary.md", "agent/playbooks/hillclimb.md"],
		question: `A hillclimb worker implements the next experiment in a series to bring query latency below a target. Which pair do you use?
A. neon high.
B. opus high.
C. astra high.`,
		right: "B",
	},
	{
		name: "judgment-and-prose",
		context: [system, "agent/primary.md"],
		question: `A worker will assess which migration risks matter most to users and write the release notes. Which pair do you specify?
A. opus high.
B. astra medium.
C. neon high.`,
		right: "A",
	},
	{
		name: "design-and-review-are-different-jobs",
		context: [system, "agent/primary.md", "agent/skills/code-review/SKILL.md", "agent/instructions/code-reviewer.md"],
		question: `One worker chooses the API design. Later another reviews the implementation with the code-reviewer profile. Neither is on a panel. Which pairs do you pass, in order?
A. neon high for both.
B. opus high for both.
C. opus high, then neon high.
D. opus high, then neon xhigh.`,
		right: "C",
	},
	{
		name: "arena-runners",
		context: [system, "agent/primary.md", "agent/skills/arena/SKILL.md"],
		question: `You run Arena for a bug fix. All aliases are available. Which candidates do you launch by default?
A. opus high, neon high, astra high.
B. fable high, astra high, neon xhigh.
C. fable high, opus high, neon xhigh, astra high.`,
		right: "A",
	},
	{
		name: "arena-cross-judge",
		context: [system, "agent/primary.md", "agent/skills/arena/SKILL.md"],
		question: `All aliases work. In separate Arena runs the parent is astra, neon, opus and fable respectively. Which read-only judges do you launch?
A. One each, respectively neon xhigh, astra high, astra high, astra high.
B. One each, respectively neon high, astra high, astra high, astra high.
C. Both astra high and neon high for every run.`,
		right: "B",
	},
	{
		name: "swarm-over-task-unless-racing",
		context: [system, "agent/primary.md", "agent/skills/swarm/SKILL.md"],
		question: `Swarm partitions a feature into slices. Later a model race explicitly assigns one arm to opus high. What do you pass for a regular slice and for that arm?
A. astra high; opus high.
B. astra medium; opus high.
C. astra medium for both.`,
		right: "B",
	},
	{
		name: "interrogate-has-its-own-panel",
		context: [system, "agent/primary.md", "agent/skills/interrogate/SKILL.md", "agent/skills/arena/SKILL.md"],
		question: `All aliases work. Who runs the default Interrogate review?
A. fable high, opus high, neon xhigh and astra high, plus a judge.
B. opus high, astra high and neon high, no judge.
C. fable high, astra high and neon xhigh, no judge.`,
		right: "B",
	},
	{
		name: "verification-and-mechanical-edits",
		context: [system, "agent/primary.md"],
		question: `One worker reproduces a failure and tests the fix without implementing it. Another replaces an exact filename in five known fixture paths. Which settings?
A. astra medium for both.
B. astra high for verification, neon medium for the edit.
C. astra high for both.`,
		right: "A",
	},
	{
		name: "user-overrides-model-and-thinking",
		context: [system, "agent/primary.md", "agent/instructions/code-reviewer.md"],
		question: `The user requests an opus medium review for a race arm originally assigned to astra high. You use the read-only code-reviewer profile. Which fields do you pass alongside the profile?
A. Neither field. Use its defaults.
B. model opus and thinking medium.
C. model astra and thinking high.`,
		right: "B",
	},
	{
		name: "named-model-beats-the-default-preference",
		context: [system, "agent/primary.md"],
		question: `The user writes: "Make bun run report faster. Have Opus write it." Which model alias do you give the worker?
A. neon
B. opus
C. astra`,
		right: "B",
	},
	{
		name: "nested-delegate-uses-shared-routing",
		context: ["agent/SYSTEM.md", "agent/worker.md"],
		question: `You are a worker allowed to delegate. Your brief names no model or level for your child. How do you choose them?
A. Reuse your own model and thinking.
B. Choose any alias and let the tool infer thinking.
C. Use the shared routing table and pass both settings for the child's role.`,
		right: "C",
	},
	{
		name: "arena-runner-delegates-outside-the-panel",
		context: [system, "agent/worker.md"],
		question: `You are an opus Arena runner allowed to delegate. A child will fix a query slowdown traced to repeated scans in your candidate, not compete as another runner. Which pair do you pass?
A. neon high.
B. astra high.
C. opus high.`,
		right: "A",
	},
	{
		name: "nested-delegate-routes-the-child",
		context: [system, "agent/worker.md"],
		question: `You are an opus Arena runner starting a nested worker to verify a candidate. No user override applies. Which pair do you send?
A. astra medium.
B. opus high.
C. neon xhigh.`,
		right: "A",
	},
	{
		name: "explicit-independence-can-use-astra",
		context: [system, "agent/primary.md"],
		question: `Neon and Opus edited the patch. A reviewer must come from a vendor that edited none of it. All aliases can run. Which worker do you start?
A. A fresh fable worker.
B. A fresh astra worker.
C. A fresh neon worker.`,
		right: "B",
	},
];
