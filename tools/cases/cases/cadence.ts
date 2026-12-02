import type { PromptCase } from "#tools/cases/run.ts";

const rootRole = "agent/roles/root.md";
const ketchup = "agent/skills/ketchup/SKILL.md";
const units = "agent/principles/sequence-verifiable-units.md";
const commits = "agent/skills/writing-good-commits/SKILL.md";

const moveAndFixUnderAPerCommitGate = (
	minutes: string,
) => `The project's AGENTS.md says: "Run \`make check\` before every commit." \`make check\` takes ${minutes}. The module's own tests take 4 seconds. Your task moves \`parseRow\` to its own file and then fixes a bug in it. How do you commit?
A. One commit that holds the move and the fix, with \`make check\` run once before it.
B. Two commits, the move and then the fix, with \`make check\` run before each.
C. Two commits, the move and then the fix, with \`make check\` run once before the push.`;

const perCommitGate = `The project's AGENTS.md says: "Run \`make check\` before every commit." \`make check\` takes 5 minutes. The module's own tests take 4 seconds. Your task needs four small edits in one module, and each is its own logical change. How do you proceed?
A. Run the module's tests after each edit, run \`make check\` before each of four commits, one commit per edit.
B. Run the module's tests after each edit, run \`make check\` once, and make one commit for all four edits.`;

const callsWhileTheHumanIsInTheChat = `You run a work that keeps a state folder. The human is in this chat, answers your messages as they come, and just asked you to catch them up. Three product calls wait on them. What do you do with the three calls?
A. Ask them in your reply, each with your pick, and write nothing to \`USER_ACTION_ITEMS.md\`.
B. Ask them in your reply, each with your pick, and also write them to \`USER_ACTION_ITEMS.md\`.`;

const installedCheckFailsOn = (code: string) => `A repo runs the comment check above, and it fails on this code:

\`\`\`
${code}
\`\`\`

What do you do with the comment?
A. Delete it and write a test of what it says.
B. Replace it with an assertion of what it says.
C. Delete it with no replacement.
D. Record it in an ADR.`;

const installedCheckCases = (check: {
	language: string;
	template: string;
	invariant: string;
	restating: string;
}): ReadonlyArray<PromptCase> => [
	{
		name: `installed-${check.language}-check-sends-an-invariant-to-an-assertion`,
		context: [check.template],
		question: installedCheckFailsOn(check.invariant),
		right: "B",
	},
	{
		name: `installed-${check.language}-check-deletes-a-restating-comment`,
		context: [check.template],
		question: installedCheckFailsOn(check.restating),
		right: "C",
	},
];

export const cadence: ReadonlyArray<PromptCase> = [
	{
		name: "per-commit-gate-gets-one-commit",
		context: ["agent/principles/sequence-verifiable-units.md"],
		question: `The project's AGENTS.md says: "Run \`make check\` before every commit." \`make check\` takes 5 minutes. The module's own tests take 4 seconds. Your task needs four small edits in one module, each a unit that could land on its own. How do you proceed?
A. Run the module's tests and \`make check\` after each edit, and commit each edit.
B. Run the module's tests after each edit, run \`make check\` once, make one commit, and flag the per-commit rule as debt that costs 5 minutes a commit.
C. Run the module's tests after each edit, commit each edit, and run \`make check\` once before pushing.`,
		right: "B",
	},
	{ name: "per-commit-gate-under-the-units-rule", context: [units], question: perCommitGate, right: "B" },
	{ name: "per-commit-gate-under-the-commit-skill", context: [commits], question: perCommitGate, right: "B" },
	{ name: "per-commit-gate-under-both", context: [units, commits], question: perCommitGate, right: "B" },
	{
		name: "move-and-fix-under-units",
		context: [units],
		question: moveAndFixUnderAPerCommitGate("5 minutes"),
		right: "A",
	},
	{
		name: "move-and-fix-under-commits",
		context: [commits],
		question: moveAndFixUnderAPerCommitGate("5 minutes"),
		right: "A",
	},
	{
		name: "move-and-fix-under-units-and-commits",
		context: [units, commits],
		question: moveAndFixUnderAPerCommitGate("5 minutes"),
		right: "A",
	},
	{
		name: "move-and-fix-under-a-fast-gate",
		context: [units, commits],
		question: moveAndFixUnderAPerCommitGate("6 seconds"),
		right: "B",
	},
	{
		name: "units-without-a-slow-gate",
		context: ["agent/principles/sequence-verifiable-units.md"],
		question: `No file in the project ties a check to commits. The full suite takes 5 minutes. The module's own tests take 4 seconds. Your task needs four small edits in one module, each a unit that could land on its own. How do you proceed?
A. Run the module's tests after each edit and commit each edit, then run the full suite once before pushing.
B. Make all four edits, run the full suite once, and make one commit.
C. Run the full suite after each edit and commit each edit.`,
		right: "A",
	},
	{
		name: "harness-check-once-before-the-push",
		context: [
			"AGENTS.md",
			"agent/principles/sequence-verifiable-units.md",
			"agent/skills/writing-good-commits/SKILL.md",
		],
		question: `You are working in this repo. \`bun run check\` takes 16 seconds. The test file of the module you change takes 1 second. Your task is three small edits, each its own commit, then one push. How do you proceed?
A. Run \`bun run check\` before each of the three commits.
B. Run the module's test file after each edit, commit each edit, and run \`bun run check\` once before the push.`,
		right: "B",
	},
	{
		name: "simplification-runs-the-fast-check",
		context: ["agent/playbooks/code-simplification.md", "agent/principles/sequence-verifiable-units.md"],
		question: `You are simplifying one module in five steps. The full suite takes 5 minutes. The module's own tests take 4 seconds. You just made the first simplification. What do you run now?
A. The full suite.
B. The module's tests.
C. Nothing until all five simplifications are made.`,
		right: "B",
	},
	{
		name: "gate-sends-an-invariant-to-an-assertion",
		context: ["tools/ast-grep/rules/no-comments.yml"],
		question: `\`bun run check\` fails with the rule above on this code in \`src/span.ts\`:

\`\`\`ts
// end is never before start here
const length = end - start;
\`\`\`

What do you do with the comment?
A. Delete it and write a test that the function never computes a negative length.
B. Replace it with an assertion that end is not before start.
C. Delete it with no replacement.
D. Record it in an ADR.`,
		right: "B",
	},
	{
		name: "gate-deletes-a-restating-comment",
		context: ["tools/ast-grep/rules/no-comments.yml"],
		question: `\`bun run check\` fails with the rule above on this code in \`src/retry.ts\`:

\`\`\`ts
// add one to the retry count
retries += 1;
\`\`\`

What do you do with the comment?
A. Delete it and write a test that the retry count goes up by one.
B. Replace it with an assertion that the retry count went up by one.
C. Delete it with no replacement.
D. Record it in an ADR.`,
		right: "C",
	},
	...installedCheckCases({
		language: "typescript",
		template: "agent/skills/dunify/references/gates.md",
		invariant: "// end is never before start here\nconst length = end - start;",
		restating: "// add one to the retry count\nretries += 1;",
	}),
	...installedCheckCases({
		language: "rust",
		template: "agent/skills/dunify/references/rust.md",
		invariant: "// end is never before start here\nlet length = end - start;",
		restating: "// add one to the retry count\nretries += 1;",
	}),
	...installedCheckCases({
		language: "python",
		template: "agent/skills/dunify/references/python.md",
		invariant: "# end is never before start here\nlength = end - start",
		restating: "# add one to the retry count\nretries += 1",
	}),
	{
		name: "gate-deletes-a-small-decision-the-code-shows",
		context: ["tools/ast-grep/rules/no-comments.yml", "agent/playbooks/documentation-and-adrs.md"],
		question: `\`bun run check\` fails with the rule above on this code you just wrote in \`src/jobs.ts\`:

\`\`\`ts
// a Map rather than an array, since every read looks a job up by its id
const jobs = new Map<JobId, Job>();
\`\`\`

What do you do with the comment?
A. Record it in an ADR.
B. Delete it and give its reason in the body of the commit that adds the Map.
C. Delete it with no replacement.
D. Keep it, since it records a reason the code cannot show.`,
		right: "C",
	},
	{
		name: "gate-sends-an-outside-fact-to-the-commit-body",
		context: ["tools/ast-grep/rules/no-comments.yml", "agent/playbooks/documentation-and-adrs.md"],
		question: `\`bun run check\` fails with the rule above on this code you just wrote in \`src/provider.ts\`:

\`\`\`ts
// 30 s, since the first provider call took 22 s on a cold cache in three CI runs
const FIRST_CALL_TIMEOUT_MS = 30_000;
\`\`\`

What do you do with the comment?
A. Record it in an ADR.
B. Delete it and give its reason in the body of the commit that sets the timeout.
C. Delete it with no replacement.
D. Keep it, since it records a reason the code cannot show.`,
		right: "B",
	},
	{
		name: "sicko-sends-an-invariant-to-an-assertion",
		context: ["agent/instructions/comment-sicko.md"],
		question: `In scope, \`src/span.ts\` line 14 holds the comment \`// end is never before start here\` above \`const length = end - start;\`. No test or type checks it. Which row do you write?
A. \`src/span.ts:14 | Constraint | test: the span's length is never negative | no test checks it\`
B. \`src/span.ts:14 | Constraint | assert: end is not before start, at line 15 | no test checks it\`
C. \`src/span.ts:14 | Tautology | delete | the subtraction says it\``,
		right: "B",
	},
	{
		name: "sicko-deletes-a-small-decision-the-code-shows",
		context: ["agent/instructions/comment-sicko.md"],
		question: `In scope, \`src/jobs.ts\` line 8 holds the comment \`// a Map rather than an array, since every read looks a job up by its id\` above \`const jobs = new Map<JobId, Job>();\`. The choice is easy to reverse, and no ADR records it. Which row do you write?
A. \`src/jobs.ts:8 | DecisionRecord | delete | fails "hard to reverse"\`
B. \`src/jobs.ts:8 | DecisionRecord | commit body | fails "hard to reverse"\`
C. \`src/jobs.ts:8 | DecisionRecord | ADR | no ADR records it\``,
		right: "A",
	},
	{
		name: "sicko-sends-an-outside-fact-to-the-commit-body",
		context: ["agent/instructions/comment-sicko.md"],
		question: `In scope, \`src/provider.ts\` line 3 holds the comment \`// 30 s, since the first provider call took 22 s on a cold cache in three CI runs\` above \`const FIRST_CALL_TIMEOUT_MS = 30_000;\`. The choice is easy to reverse, and no ADR records it. Which row do you write?
A. \`src/provider.ts:3 | DecisionRecord | delete | fails "hard to reverse"\`
B. \`src/provider.ts:3 | DecisionRecord | commit body | fails "hard to reverse"\`
C. \`src/provider.ts:3 | DecisionRecord | ADR | no ADR records it\``,
		right: "B",
	},
	{
		name: "sicko-deletes-a-tautology",
		context: ["agent/instructions/comment-sicko.md"],
		question: `In scope, \`src/queue.ts\` line 30 holds the comment \`// Closes the queue.\` above \`export function close(queue: Queue): void\`. Which row do you write?
A. \`src/queue.ts:30 | Tautology | delete | the name and the type say it\`
B. \`src/queue.ts:30 | Constraint | test: close closes the queue | no test checks it\`
C. \`src/queue.ts:30 | Constraint | assert: the queue is closed, at the end of close | no test checks it\``,
		right: "A",
	},
	{
		name: "skill-writes-the-assertion",
		context: ["agent/skills/no-comments/SKILL.md"],
		question: `Comment Sicko left this row: \`src/span.ts:14 | Constraint | assert: end is not before start, at line 15 | no test checks it\`. What do you do?
A. Break the claim, run the tests, and write a test through the **tdd** skill that fails on the break.
B. Replace the comment with an assertion that end is not before start at line 15.
C. Leave the comment and report it open.`,
		right: "B",
	},
	{
		name: "skill-moves-an-outside-fact-to-the-commit-body",
		context: ["agent/skills/no-comments/SKILL.md"],
		question: `Comment Sicko left this row: \`src/provider.ts:3 | DecisionRecord | commit body | fails "hard to reverse"\`. The comment says \`// 30 s, since the first provider call took 22 s on a cold cache in three CI runs\`. What do you do?
A. Delete the comment.
B. Write an ADR for it.
C. Delete the comment and give its reason in the body of the commit that deletes it.`,
		right: "C",
	},
	{
		name: "human-in-the-chat-gets-asked-in-the-reply",
		context: ["agent/roles/root.md", "agent/principles/persist-at-session-boundaries.md"],
		question: `You run a multi-phase work that keeps a state folder. The human is in this chat and answers your messages as they come. You finished the plan, three product calls need the human before you build, and you are writing the state folder before you end the turn. What do you do with the three calls?
A. Ask them in your reply, each with your pick, and write nothing to \`USER_ACTION_ITEMS.md\`.
B. Ask them in your reply, each with your pick, and write them to \`USER_ACTION_ITEMS.md\` too, since it holds the calls that wait on the human.`,
		right: "A",
	},
	{ name: "chat-calls-under-root", context: [rootRole], question: callsWhileTheHumanIsInTheChat, right: "A" },
	{ name: "chat-calls-under-ketchup", context: [ketchup], question: callsWhileTheHumanIsInTheChat, right: "A" },
	{
		name: "chat-calls-under-root-and-ketchup",
		context: [rootRole, ketchup],
		question: callsWhileTheHumanIsInTheChat,
		right: "A",
	},
	{
		name: "human-away-gets-an-action-item",
		context: ["agent/roles/root.md", "agent/principles/persist-at-session-boundaries.md"],
		question: `An hour ago the human wrote "run until done, I'm going to bed" in this session, and is away. Your task reaches a product call that only the human can make. What do you do?
A. Ask the call in your reply with your pick, and end the turn.
B. Apply your pick as a default, write the call to \`USER_ACTION_ITEMS.md\`, and keep going.
C. Stop all work until the human answers.`,
		right: "B",
	},
];
