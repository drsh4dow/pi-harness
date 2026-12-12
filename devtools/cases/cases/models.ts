import type { PromptCase } from "#devtools/cases/run.ts";

const swarm = "agent/skills/swarm/SKILL.md";

const modelTable = "src/features/owned-work/models.ts";

const arena = "agent/skills/arena/SKILL.md";

const feature = "agent/playbooks/feature.md";

const root = "agent/roles/root.md";

const params = "src/features/owned-work/session/params.ts";

const perfIssue = "agent/playbooks/perf-issue.md";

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
	{
		name: "scoped-rename-goes-to-mechanical",
		context: [feature, modelTable],
		question: `You are an owner. Your slice renames the private helper \`toRow\` to \`toLedgerRow\` in \`src/ledger/\`. It is not exported, no string or stored key holds its name, and \`bun run typecheck\` fails on any call site you miss. Which model alias do you give the leaf that makes the edit?
A. \`mechanical\`
B. \`code\`
C. \`refine\``,
		right: "A",
	},
	{
		name: "one-line-wire-rename-is-not-mechanical",
		context: [feature, modelTable],
		question: `You are an owner. Your slice renames the field \`retryCount\` to \`retries\` in the JSON response that \`src/api/handler.ts\` builds. The edit is one line. The mobile app, released on its own schedule, reads that field, and nobody has said how its older versions keep working. What do you do?
A. Start a leaf on \`mechanical\` to change the line, since the edit is one line.
B. Settle how older app versions keep working, then start a leaf on \`code\` with that contract.
C. Start a leaf on \`refine\` to make the smallest edit.`,
		right: "B",
	},
	{
		name: "ambiguous-rename-match-returns-to-the-owner",
		context: [feature, modelTable],
		question: `You are an owner. A leaf on \`mechanical\` renamed \`userId\` to \`accountId\` at 13 call sites in \`src/\`. It left one match unchanged and returned it: the key \`userId\` in the message \`src/queue/publish.ts\` sends to another service. What do you do next?
A. Continue the same leaf and tell it to rename that match too, so the rename is complete.
B. Decide yourself whether the message key changes, and hand any resulting change to a leaf on \`code\` with that decision.
C. Start a leaf on \`refine\` to decide the match and edit it.`,
		right: "B",
	},
	{
		name: "debugging-goes-to-one-code-leaf",
		context: ["agent/playbooks/bug-fix.md", modelTable],
		question: `You are an owner. \`src/sync.test.ts\` started failing after the last merge, and nobody knows why. How do you hand off the fix?
A. Start leaves on \`lead\`, \`code\` and \`refine\` at once, and keep the first fix that passes.
B. Start one leaf on \`mechanical\`, since the fix is likely small.
C. Start one leaf on \`code\` that reproduces the failure, fixes it, and shows the test before and after.
D. Start one leaf on \`refine\` that reproduces the failure and fixes it.`,
		right: "C",
	},
	{
		name: "speedup-goes-straight-to-refine",
		context: [perfIssue, modelTable],
		question: `You are an owner. Your slice makes \`bun run report\` faster with byte-identical output. A profile shows \`src/report.ts\` parses the same config file once per row. How do you hand off the edit?
A. One leaf on \`refine\` that removes the repeated parse and shows the profile and the output before and after.
B. A leaf on \`code\` that writes the fix, then a leaf on \`refine\` that critiques and reworks its patch.
C. One leaf on \`code\` that writes the fix and shows the profile before and after.`,
		right: "A",
	},
	{
		name: "deletion-goes-straight-to-refine",
		context: [feature, modelTable],
		question: `You are an owner. Your slice deletes the v1 import path in \`src/import/\`. No caller has passed \`version: 1\` since last year, and the v2 tests must keep passing. How do you hand off the edit?
A. A leaf on \`code\` that deletes it, then a leaf on \`refine\` that looks for more to cut.
B. One leaf on \`refine\` that deletes the path and its helpers and shows the v2 tests still pass.
C. One leaf on \`mechanical\`, since deleting code needs no judgment.`,
		right: "B",
	},
	{
		name: "release-notes-go-straight-to-refine",
		context: [root, params, modelTable],
		question: `The user asks for the v2.3 release notes in \`docs/releases/2.3.md\`, for people who run the CLI. The facts are in \`CHANGELOG.md\`, and readers should rerun \`pi doctor\` after they upgrade. How do you get them written?
A. One leaf on \`refine\`, briefed with the audience, the facts, what to leave out and the action readers take.
B. A leaf on \`code\` that drafts them, then a leaf on \`refine\` that rewrites the draft.
C. One leaf on \`code\`, briefed with the audience, the facts, what to leave out and the action readers take.`,
		right: "A",
	},
	{
		name: "named-model-beats-the-assignment-rule",
		context: [root, perfIssue, modelTable],
		question: `The user writes: "Make \`bun run report\` faster. Have Opus write it." A profile shows \`src/report.ts\` parses the same config file once per row. Which model alias does your call for the leaf that makes the edit name?
A. \`refine\`, since a speedup goes to that alias
B. \`code\`
C. \`lead\``,
		right: "B",
	},
	{
		name: "ordinary-question-needs-no-delegate",
		context: [root, params, modelTable],
		question: `The user asks in chat what \`modelOf\` in \`src/features/owned-work/models.ts\` returns when a leaf names \`refine\`. You have read the file. What do you do?
A. Answer from the code yourself.
B. Start a leaf on \`code\` to research it, then relay its answer.
C. Write the answer, then start a leaf on \`refine\` to polish it before you reply.`,
		right: "A",
	},
	{
		name: "tool-only-count-needs-no-delegate",
		context: [root, params, modelTable],
		question: `The user asks how many files under \`src/\` import \`effect/Schema\`. What do you do?
A. Run \`grep -rl\` yourself and report the count.
B. Start a leaf on \`mechanical\` to sweep the files and count them.
C. Start a leaf on \`code\` to find and count them.`,
		right: "A",
	},
];
