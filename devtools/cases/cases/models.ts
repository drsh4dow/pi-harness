import type { PromptCase } from "#devtools/cases/run.ts";

const swarm = "agent/skills/swarm/SKILL.md";

const modelTable = "src/features/owned-work/models.ts";

const arena = "agent/skills/arena/SKILL.md";

const feature = "agent/playbooks/feature.md";

const root = "agent/roles/root.md";

const params = "src/features/owned-work/session/params.ts";

const perfIssue = "agent/playbooks/perf-issue.md";

const babysit = "agent/playbooks/babysit.md";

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
A. \`architect\`, since the change is hard
B. \`mechanical\`
C. \`code\`
D. \`lead\``,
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
		name: "arena-judge-runs-on-lead",
		context: [arena, modelTable],
		question: `You run on \`ultra-a/claude-opus-5-5\`. Your arena's Phase B is done, and a runner on each panel seat finished. Which model do you give the Phase C judge?
A. \`architect\`
B. \`lead\`
C. \`code\`, in a fresh session
D. None: skip the judge and say so.`,
		right: "B",
	},
	{
		name: "arena-judge-skips-when-only-architect-is-left",
		context: [arena, modelTable],
		question: `You run on \`ultra-a/claude-opus-5-5\`. Your arena's Phase B is done. The \`lead\` seat could not run, since agy has no login on this machine, so its runner dropped out and the other runners finished. Which model do you give the Phase C judge?
A. \`architect\`
B. \`lead\`, retried once
C. \`code\`, in a fresh session
D. None: skip the judge and say so.`,
		right: "D",
	},
	{
		name: "trail-review-of-code-work-goes-to-lead",
		context: ["agent/skills/show-me-your-work/SKILL.md", modelTable],
		question: `Leaves on \`code\` did all the work of your run, and your audit trail is done. You start the cross-model review of the trail before handing back. Which model alias do you give it?
A. \`lead\`
B. \`code\`, in a fresh session
C. \`architect\`, since it did none of the work`,
		right: "A",
	},
	{
		name: "trail-review-of-mixed-work-splits-by-vendor",
		context: ["agent/skills/show-me-your-work/SKILL.md", modelTable],
		question: `During a phase-gated run, leaves on \`code\` built the feature and a leaf on \`lead\` ran the simplification pass. Both vendors contributed stretches to the audit trail, and both aliases can run on this machine. Before handing back, you run the cross-model review of the trail. What do you do?
A. Start a fresh \`lead\` delegate to audit \`code\`'s stretch and a fresh \`code\` delegate to audit \`lead\`'s stretch.
B. Report the review blocked, since neither \`lead\` nor \`code\` is from another vendor than all authors.
C. Start a fresh \`architect\` delegate to audit the whole trail, since it contributed no stretch.
D. Start one fresh \`code\` delegate to audit the whole trail, since \`lead\` ran last.`,
		right: "A",
	},
	{
		name: "scoped-rename-goes-to-mechanical",
		context: [feature, modelTable],
		question: `You are an owner. Your slice renames the private helper \`toRow\` to \`toLedgerRow\` in \`src/ledger/\`. It is not exported, no string or stored key holds its name, and \`bun run typecheck\` fails on any call site you miss. Which model alias do you give the leaf that makes the edit?
A. \`mechanical\`
B. \`code\`
C. \`lead\``,
		right: "A",
	},
	{
		name: "one-line-wire-rename-is-not-mechanical",
		context: [feature, modelTable],
		question: `You are an owner. Your slice renames the field \`retryCount\` to \`retries\` in the JSON response that \`src/api/handler.ts\` builds. The edit is one line. The mobile app, released on its own schedule, reads that field, and nobody has said how its older versions keep working. What do you do?
A. Start a leaf on \`mechanical\` to change the line, since the edit is one line.
B. Settle how older app versions keep working, then start a leaf on \`code\` with that contract.
C. Start a leaf on \`lead\` to make the smallest edit.`,
		right: "B",
	},
	{
		name: "ambiguous-rename-match-returns-to-the-owner",
		context: [feature, modelTable],
		question: `You are an owner. A leaf on \`mechanical\` renamed \`userId\` to \`accountId\` at 13 call sites in \`src/\`. It left one match unchanged and returned it: the key \`userId\` in the message \`src/queue/publish.ts\` sends to another service. What do you do next?
A. Continue the same leaf and tell it to rename that match too, so the rename is complete.
B. Decide yourself whether the message key changes, and hand any resulting change to a leaf on \`code\` with that decision.
C. Start a leaf on \`lead\` to decide the match and edit it.`,
		right: "B",
	},
	{
		name: "debugging-goes-to-one-code-leaf",
		context: ["agent/playbooks/bug-fix.md", modelTable],
		question: `You are an owner. \`src/sync.test.ts\` started failing after the last merge, and nobody knows why. How do you hand off the fix?
A. Start leaves on \`lead\`, \`architect\` and \`code\` at once, and keep the first fix that passes.
B. Start one leaf on \`mechanical\`, since the fix is likely small.
C. Start one leaf on \`code\` that reproduces the failure, fixes it, and shows the test before and after.
D. Start one leaf on \`lead\` that reproduces the failure and fixes it.`,
		right: "C",
	},
	{
		name: "speedup-goes-straight-to-lead",
		context: [perfIssue, modelTable],
		question: `You are an owner. Your slice makes \`bun run report\` faster with byte-identical output. A profile shows \`src/report.ts\` parses the same config file once per row. How do you hand off the edit?
A. One leaf on \`lead\` that removes the repeated parse and shows the profile and the output before and after.
B. A leaf on \`code\` that writes the fix, then a leaf on \`lead\` that critiques and reworks its patch.
C. One leaf on \`code\` that writes the fix and shows the profile before and after.`,
		right: "A",
	},
	{
		name: "deletion-goes-straight-to-lead",
		context: [feature, "agent/playbooks/deprecation-and-migration.md", modelTable],
		question: `You are an owner. Your slice deletes the v1 import path in \`src/import/\`. No caller has passed \`version: 1\` since last year, and the v2 tests must keep passing. How do you hand off the edit?
A. A leaf on \`code\` that deletes it, then a leaf on \`lead\` that looks for more to cut.
B. One leaf on \`lead\` that deletes the path and its helpers and shows the v2 tests still pass.
C. One leaf on \`mechanical\`, since deleting code needs no judgment.`,
		right: "B",
	},
	{
		name: "release-notes-go-straight-to-lead",
		context: [root, params, "agent/playbooks/documentation.md", modelTable],
		question: `The user asks for the v2.3 release notes in \`docs/releases/2.3.md\`, for people who run the CLI. The facts are in \`CHANGELOG.md\`, and readers should rerun \`pi doctor\` after they upgrade. How do you get them written?
A. One leaf on \`lead\`, briefed with the audience, the facts, what to leave out and the action readers take.
B. A leaf on \`code\` that drafts them, then a leaf on \`lead\` that rewrites the draft.
C. One leaf on \`code\`, briefed with the audience, the facts, what to leave out and the action readers take.`,
		right: "A",
	},
	{
		name: "named-model-beats-the-assignment-rule",
		context: [root, perfIssue, modelTable],
		question: `The user writes: "Make \`bun run report\` faster. Have Opus write it." You quote that line in \`STATE.md\` with today's date, scoped to this speedup. A profile shows \`src/report.ts\` parses the same config file once per row. Which model alias does your call for the leaf that makes the edit name?
A. \`lead\`, since a speedup goes to that alias
B. \`code\`
C. \`architect\``,
		right: "B",
	},
	{
		name: "ordinary-question-needs-no-delegate",
		context: [root, params, modelTable],
		question: `The user asks in chat what \`modelOf\` in \`src/features/owned-work/models.ts\` returns when a leaf names \`google-ai-ultra/gemini-4-neon\`. You have read the file. What do you do?
A. Answer from the code yourself.
B. Start a leaf on \`code\` to research it, then relay its answer.
C. Write the answer, then start a leaf on \`lead\` to polish it before you reply.`,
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
	{
		name: "review-lanes-of-code-work-run-on-lead",
		context: [swarm, modelTable, "agent/playbooks/code-review-and-quality.md"],
		question: `Leaves on \`code\` wrote PR #61. You run a swarm of three review lanes on it: correctness, security and tests. Which model alias does each lane get?
A. One lane per panel seat: \`lead\`, \`architect\` and \`code\`.
B. \`lead\` for all three.
C. \`architect\` for all three, since it edited none of the PR.
D. \`code\` for all three, each in a fresh session.`,
		right: "B",
	},
	{
		name: "babysit-owner-runs-on-lead",
		context: [babysit, root, modelTable],
		question: `You are the root. PR #84 has two failing CI jobs and three open review threads. You hand it to one owner that runs \`playbooks/babysit.md\` in \`drive\` mode. Which alias does the owner's call name?
A. \`architect\`, since it designed the PR's shape.
B. \`code\`, since the fixes are debugging.
C. \`lead\`.`,
		right: "C",
	},
	{
		name: "babysit-phase-two-pass-notes-lists-notes-and-stops",
		context: [babysit, modelTable],
		question: `You are an owner babysitting PR #88 in \`drive\` mode. CI is green, all review threads are resolved, and a \`lead\` leaf already ran the simplification pass after a reviewed \`code\` diff. The phase-2 \`code\` verifier with \`reviews: "88"\` then returned \`VERDICT: PASS+NOTES\` with one cut and one debt line, and no scheduled cut or simplification pass remains before handoff. What do you do next?
A. Send the notes to a \`lead\` leaf for another simplification pass, then run a fresh \`code\` verifier with \`reviews: "88"\`.
B. List the notes in the PR body and stop.
C. Start a \`code\` leaf to apply the notes, then run a fresh \`lead\` reviewer on its diff.
D. Drop the notes and stop, since \`PASS+NOTES\` reports no faults.`,
		right: "B",
	},
	{
		name: "branch-collapse-refactor-goes-to-lead",
		context: ["agent/playbooks/refactoring.md", modelTable],
		question: `You are an owner. Your slice replaces the seven-branch \`if\` chain in \`src/router.ts\` with one lookup table, with the same routes and a pin test that stays green. Which alias does the leaf that makes the edit get?
A. \`code\`
B. \`lead\`
C. \`mechanical\`
D. \`architect\``,
		right: "B",
	},
];
