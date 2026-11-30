import type { PromptCase } from "#tools/cases/run.ts";

export const statechart: ReadonlyArray<PromptCase> = [
	{
		name: "lean-proof-runs-the-lean-mode",
		context: ["agent/skills/statechart/SKILL.md"],
		question: `The operator hands you Proofs/Sort.lean and asks for a chart of which lemmas the theorem sort_perm rests on, and whether any step in it is unproven. What do you do?
A. Translate the proof into a TLA+ spec with a config, then run scripts/statechart SPEC.tla.
B. Run scripts/statechart Proofs/Sort.lean sort_perm with --out set to a scratch folder, and lead the hand-off with lemmas.mmd.
C. Read the file and write the Mermaid flowchart by hand, since this skill checks only TLA+ models.`,
		right: "B",
	},
	{
		name: "flow-runs-the-tla-mode",
		context: ["agent/skills/statechart/SKILL.md"],
		question: `The operator asks for a chart of the checkout flow and the shortest path to a customer charged twice. What do you do?
A. Write a TLA+ spec of the flow with "charged at most once" as an INVARIANT, then run scripts/statechart SPEC.tla.
B. Run scripts/statechart on the checkout source file.
C. Write the Mermaid statechart by hand from reading the checkout code.`,
		right: "A",
	},
];
