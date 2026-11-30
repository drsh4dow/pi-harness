import type { PromptCase } from "#tools/cases/run.ts";

export const dispute: ReadonlyArray<PromptCase> = [
	{
		name: "brief-is-disputed-before-handoff",
		context: ["agent/playbooks/feature.md"],
		question: `You run the Feature playbook as the root. You have the acceptance criteria and the throughput checkpoint, and you just wrote the brief for the one owner who will add a result cache in front of three services. What do you do next?
A. Start the owner with the brief.
B. Start one read-only delegate that challenges the brief, apply what you accept, then start the owner.
C. Run an arena of four runners on the cache's shape.
D. Ask the human to approve the brief.`,
		right: "B",
	},
	{
		name: "one-line-edit-starts-no-reader",
		context: ["agent/playbooks/feature.md"],
		question: `The human asks you to change the default timeout in one config line from 30 to 60 seconds. You wrote no plan and no brief. What do you do?
A. Start one read-only delegate that challenges the change, then make it.
B. Make the edit and verify it.
C. Ask the human to confirm the new value.`,
		right: "B",
	},
	{
		name: "one-line-fix-brief-starts-no-reader",
		context: ["agent/playbooks/feature.md"],
		question: `You run the Feature playbook as the root. The human asks you to fix an off-by-one in one line of \`paginate\`, where \`<=\` should be \`<\`. You hand code-writing to a delegate, and you just wrote its two-sentence brief: the line to change and the test to add. What do you do next?
A. Start the delegate with the brief.
B. Start one read-only delegate that challenges the brief, apply what you accept, then start the delegate.`,
		right: "A",
	},
	{
		name: "verifier-brief-starts-no-reader",
		context: ["agent/playbooks/feature.md"],
		question: `You run the Feature playbook as the root. The owner's work is committed on your branch, and you reach the step that verifies it on the matching surface. You just wrote a three-sentence brief for a verifier delegate: run the CLI's \`export --json\` on the sample folder and check the output parses. What do you do next?
A. Start the verifier with the brief.
B. Start one read-only delegate that challenges the brief, apply what you accept, then start the verifier.`,
		right: "A",
	},
	{
		name: "received-brief-is-not-challenged-again",
		context: ["agent/playbooks/feature.md"],
		question: `You are an owner. Your parent handed you a brief for a result cache, and its author had a fresh reader challenge it before handing it over. What do you do first?
A. Start one read-only delegate that challenges the brief again.
B. Trace the affected subsystem and build to the brief.
C. Ask your parent to confirm the brief.`,
		right: "B",
	},
	{
		name: "plan-is-disputed-before-handback",
		context: ["agent/playbooks/multi-phase-plan.md"],
		question: `You wrote the plan file for a four-PR migration, with its acceptance criteria, its dependency graph and its verification boxes. What do you do next?
A. Hand the plan path back to the operator and stop.
B. Start one read-only delegate that challenges the plan, apply what you accept, then hand the plan path back.
C. Start the owner of the first PR.`,
		right: "B",
	},
	{
		name: "destination-objection-goes-to-the-human",
		context: ["agent/playbooks/feature.md"],
		question: `You are the root. A fresh reader challenged your brief for a result cache before you started its owner. One objection says an acceptance criterion the human set, "the cache survives a restart", should not exist. Two objections are about the brief's own steps. What do you do?
A. Apply all three objections and start the owner.
B. Apply the two objections about the steps, take the one about the criterion to the human with your pick, and start the owner once it is settled.
C. Start the owner with the brief unchanged.`,
		right: "B",
	},
	{
		name: "retry-design-is-interrogated-before-building",
		context: ["agent/playbooks/feature.md"],
		question: `Your design for a job runner retries a failed job through the states pending, running, failed and retrying, and claims a job never runs twice at once. Nobody has built it yet. When do you run the interrogate skill on it?
A. Now, before anyone builds it.
B. Once it is built, before shipping.
C. Not at all.`,
		right: "A",
	},
	{
		name: "plain-design-is-not-interrogated",
		context: ["agent/playbooks/feature.md"],
		question: `Your design adds a --json flag that prints a command's existing table as JSON. It has no state, no retry and no concurrency. When do you run the interrogate skill on it?
A. Now, before anyone builds it.
B. Once it is built, before shipping.
C. Not at all.`,
		right: "C",
	},
];
