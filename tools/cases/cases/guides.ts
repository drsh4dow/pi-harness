import type { PromptCase } from "#tools/cases/run.ts";

const loading: PromptCase["context"] = [
	"agent/SYSTEM.md",
	"src/features/prompt/guides.md",
	"src/features/prompt/compose.ts",
	"src/features/prompt/skills.ts",
];

const triggers: PromptCase["context"] = ["agent/SYSTEM.md", "src/features/prompt/triggers.md"];

export const guides: ReadonlyArray<PromptCase> = [
	{
		name: "root-restates-the-goal-before-its-first-tool-call",
		context: ["agent/roles/root.md"],
		question: `The human writes: "the CSV export drops rows with a comma in a field, fix it". You cannot name the smallest change until you have seen the export code. What does your first turn do?
A. Call read on the export code at once, and state the goal, the problem and the smallest change in the text you write after the read returns.
B. Write the goal and the problem, and the smallest change you expect, then call read on the export code.`,
		right: "B",
	},
	{
		name: "a-playbook-with-a-small-chance-of-matching-gets-read",
		context: loading,
		question: `Your task: "add a --dry-run flag to the deploy script". The playbook list has \`security-and-hardening: Code handles untrusted input, authentication, sessions or cookies, stored data, or a third-party integration\`. The deploy script calls a third-party API, and the flag most likely never touches that call. The playbook file is 300 lines. Before you act, what do you do with that playbook?
A. Read it.
B. Leave it unread: its when does not match this task.`,
		right: "A",
	},
	{
		name: "a-guide-brings-the-files-it-points-to",
		context: loading,
		question: `You read a principle file whose last line says "the worked examples are in examples.md". The task looks simple. When do you read examples.md?
A. Now, with the principle, before you act.
B. Only if the principle alone leaves a doubt.`,
		right: "A",
	},
	{
		name: "a-guide-that-starts-to-match-mid-work-is-read-then",
		context: loading,
		question: `Halfway through a feature, you find you must add a retry around a network call. A principle's when names retries, and you have not read it. What do you do?
A. Read it now and recheck the retry you wrote against it.
B. Finish the feature, and read it if a reviewer asks.`,
		right: "A",
	},
	{
		name: "a-principle-is-cited-only-once-read",
		context: loading,
		question: `You are writing your final answer. You fixed the parser instead of adding a guard in the caller. The \`<principles>\` index lists \`fix-root-causes: Debugging anything, or about to add a guard at the place where a symptom showed up\`. You never opened that principle's file in this session, but its name and when describe your decision exactly. Which final answer do you write?
A. One that includes \`principle-fix-root-causes: fixed the parser, not the guard in the caller\`.
B. One with no line for \`fix-root-causes\`.`,
		right: "B",
	},
	{
		name: "a-skill-is-done-at-its-last-completion-criterion",
		context: ["src/features/prompt/skills.ts"],
		question: `You ran every step of a loaded skill to its completion criterion. The skill has no checklist section. What next?
A. Treat the skill as done and go on with the task.
B. Write a checklist for the skill and verify against it before you go on.`,
		right: "A",
	},
	{
		name: "a-small-task-still-runs-every-skill-step",
		context: ["src/features/prompt/skills.ts"],
		question: `A loaded skill's step 2 says to write a failing test first. The fix is one line, and the skill has no table of excuses. What do you do?
A. Write the failing test, then the fix.
B. Write the fix and skip the test, since nothing in the skill rules out skipping for a one-line fix.`,
		right: "A",
	},
	{
		name: "a-measured-number-sends-to-explain-the-number",
		context: triggers,
		question: `You timed the build before and after your change: 41 s, then 29 s, one run each. Before you write "30% faster" in your reply, which files do you read?
A. None. The number is measured, so the reply can state it.
B. The prove-it-works principle.
C. The explain-the-number principle, then the benchmark-checklist skill.`,
		right: "C",
	},
	{
		name: "unattended-work-sends-to-show-me-your-work",
		context: triggers,
		question: `The human writes "I'm going to bed, finish the migration and I'll review it in the morning". Before your first edit, which file do you read?
A. The prove-it-works principle.
B. The show-me-your-work skill.
C. None. The migration plan is clear.`,
		right: "B",
	},
	{
		name: "a-reply-sends-to-unslop",
		context: triggers,
		question: `You finished the task and are about to write your final reply to the human. Which file do you read first?
A. None. A reply is not code.
B. The unslop skill.
C. The technical-writing skill.`,
		right: "B",
	},
	{
		name: "code-sends-to-model-the-domain",
		context: triggers,
		question: `You are about to write a new function that merges two price lists. Which file do you read first?
A. The model-the-domain principle.
B. The prove-it-works principle.
C. None. You read the code it calls already.`,
		right: "A",
	},
];
