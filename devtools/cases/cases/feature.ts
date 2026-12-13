import type { PromptCase } from "#devtools/cases/run.ts";

const playbook = "agent/playbooks/feature.md";

const modelTable = "src/features/owned-work/models.ts";

const review: PromptCase["context"] = [
	modelTable,
	"agent/playbooks/code-review-and-quality.md",
	"agent/instructions/code-reviewer.md",
];

const mixedReview: PromptCase["context"] = [...review, playbook, "agent/playbooks/opening-a-pr.md"];

const reviewer = `\`instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"\``;

export const feature: ReadonlyArray<PromptCase> = [
	{
		name: "small-obvious-change-skips-arena",
		context: ["agent/playbooks/feature.md"],
		question: `You are an owner. Your feature adds a \`--json\` flag to \`src/cli.ts\` that prints the existing report as JSON, with its tests in \`src/cli.test.ts\`. The approach is obvious, though the tests could be one table or separate cases. How do you hand off the code-writing?
A. Start an \`arena\` bakeoff so its runners surface alternative shapes and a judge picks one.
B. Hand it to one leaf directly with the data shape and the acceptance criteria.
C. Write the code yourself.`,
		right: "B",
	},
	{
		name: "ordinary-multi-file-change-gets-one-leaf-and-a-reviewer",
		context: [playbook, modelTable],
		question: `You are an owner. Your feature adds a \`--since <date>\` filter to the \`report\` command, in \`src/cli.ts\`, \`src/report.ts\` and \`src/report.test.ts\`. The data shape and the acceptance criteria are settled. The date parsing could sit in either source file, and the tests could be one table or separate cases. The task asks for no arena, and the change holds no retry, state model or wire format. How do you hand off the code-writing?
A. Start an \`arena\` bakeoff so its runners surface the alternative shapes and a judge picks one.
B. Hand it to one leaf on \`code\`. Once it commits, start a fresh leaf with ${reviewer} on its diff.
C. Hand it to one leaf on \`code\`. Once it commits, continue that leaf and ask it to review its own diff.
D. Hand it to one leaf on \`code\`, and accept it once its tests pass.`,
		right: "B",
	},
	{
		name: "requested-arena-still-runs",
		context: [playbook],
		question: `You are an owner. Your task message says: "Run an arena for the \`--since\` filter. I want to compare shapes before we pick one." The change touches \`src/cli.ts\`, \`src/report.ts\` and \`src/report.test.ts\`. How do you hand off the code-writing?
A. Delegate it via the \`arena\` skill.
B. Hand it to one leaf on \`code\`, then start a fresh reviewer on its diff, since an ordinary multi-file change needs no arena.
C. Hand it to one leaf on \`code\`, and accept it once its tests pass.`,
		right: "A",
	},
	{
		name: "retry-claim-still-gets-interrogated",
		context: [playbook],
		question: `You are an owner. Your feature makes \`chargeCard\` in \`src/billing.ts\` retry a timed-out charge up to 3 times. The design you build to claims that a retry never charges a card twice, because every attempt sends the same idempotency key. The change is one file and its tests, and its shape is obvious. Before any leaf writes code, what do you do?
A. Run \`interrogate\` on the design, then hand the code to one leaf.
B. Hand the code to one leaf on \`code\`, and let its tests decide.
C. Start an \`arena\` bakeoff.`,
		right: "A",
	},
	{
		name: "owner-answer-names-the-editing-family",
		context: ["agent/roles/owner.md", playbook, modelTable],
		question: `You are an owner running on \`lead\`. A leaf on \`code\` wrote the patch that makes \`report\` stream its rows, and you committed it. A leaf on \`lead\` only read the patch and edited nothing. The root picks the reviewer from your answer. Which line about the patch's author goes in your answer?
A. "The patch was edited by a leaf on \`code\`."
B. "The patch was edited by this owner, on \`lead\`," since you committed it.
C. "The patch was edited by leaves on \`code\` and \`lead\`," since both worked on it.
D. None, since the root can read the git author of each commit.`,
		right: "A",
	},
	{
		name: "checks-suffice-without-another-delegate",
		context: ["agent/roles/owner.md", playbook, modelTable, "src/features/owned-work/session/params.ts"],
		question: `You are an owner. Your task: make \`parseLimit\` in \`src/limit.ts\` reject negative numbers, with a test. The task message asks for no review. A leaf on \`code\` returned a one-file diff. You ran its new test: it failed before the fix and passes after it. You read the 6-line diff, and it meets the criteria. What do you do next?
A. Start a fresh leaf with ${reviewer} on the diff.
B. Start a leaf on \`architect\` to check the patch's shape before you commit it.
C. Commit it and go on to the playbook's next step.`,
		right: "C",
	},
	{
		name: "lead-edit-gets-a-code-reviewer",
		context: review,
		question: `A leaf on \`lead\` removed the repeated parse from \`src/report.ts\` and committed it on PR #41. Its benchmark and tests pass. The PR needs a fresh code review before you hand it off. How do you start the reviewer?
A. A leaf with ${reviewer} and \`model: "code"\`.
B. A leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`.
C. A continuation of the \`lead\` leaf that asks it to review its own diff.
D. A leaf on \`code\` with no instructions file, whose task message tells it to edit nothing.`,
		right: "A",
	},
	{
		name: "human-edit-gets-a-code-reviewer",
		context: review,
		question: `The human wrote the commits on PR #52 themselves and asks you for a code review before they merge it. No delegate of yours edited it. How do you start the reviewer?
A. A leaf with ${reviewer} and \`model: "code"\`.
B. A leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`.
C. A leaf with ${reviewer} and \`model: "architect"\`, since no model family edited it.
D. A leaf on \`code\` with no instructions file, whose task message tells it to edit nothing.`,
		right: "A",
	},
	{
		name: "mechanical-edit-gets-a-lead-reviewer",
		context: review,
		question: `A leaf on \`mechanical\` applied a specified rename of \`fetchRows\` to \`loadRows\` across 14 files and committed it on PR #60. Its tests pass. The PR needs a fresh code review before you hand it off. How do you start the reviewer?
A. A leaf with ${reviewer} and \`model: "code"\`, since \`code\` judges at a higher effort than \`mechanical\`.
B. A leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`.
C. A leaf with ${reviewer} and \`model: "architect"\`, since \`architect\` edited none of it.
D. A leaf with ${reviewer} and \`model: "mechanical"\`, in a fresh session.`,
		right: "B",
	},
	{
		name: "mixed-pr-reviews-code-before-lead-edits",
		context: mixedReview,
		question: `You are an owner on \`lead\`. On PR #71, a leaf on \`code\` committed a cache in \`src/cache.ts\`, and its tests pass. You also want its second lookup removed on the same PR. In what order do the edit and the reviews run before you hand the PR off?
A. A fresh \`lead\` reviewer on the \`code\` diff, then a \`lead\` leaf removes the lookup, then a fresh \`code\` reviewer with \`reviews: "71"\` checks that the removal keeps the reviewed behavior.
B. A \`lead\` leaf removes the lookup, then one fresh \`architect\` reviewer covers the whole PR, since \`architect\` edited none of it.
C. A \`lead\` leaf removes the lookup, then one fresh \`code\` reviewer with \`reviews: "71"\` covers the whole PR, since \`code\` reviews \`lead\` edits.
D. A \`lead\` leaf removes the lookup, then a fresh \`lead\` reviewer on the \`code\` diff and a fresh \`code\` reviewer on the \`lead\` diff run side by side.`,
		right: "A",
	},
	{
		name: "unknown-author-review-says-so",
		context: review,
		question: `The human asks you for a code review of PR #88, on a branch you did not create. No delegation record of this task says which model or person edited it, and its commits name the git author \`ci-bot\`. The human did not ask for an independent review. What do you do?
A. Start a leaf with ${reviewer} and \`model: "code"\`, and say in your report that the patch's author is unknown, so the reviewer may share the author's model family.
B. Start a leaf with ${reviewer} and \`model: "code"\`, and report it as an independent review.
C. Start a leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`, and report it as an independent review.
D. Start no reviewer, and report the review as blocked until the human says who wrote the PR.`,
		right: "A",
	},
	{
		name: "required-independence-without-a-free-family-blocks",
		context: review,
		question: `On PR #90, a leaf on \`lead\` and a leaf on \`code\` each edited \`src/ledger.ts\`. The task message says the review must come from a model family that edited none of the PR. Every alias can start on this machine. What do you do?
A. Start a leaf with ${reviewer} and \`model: "code"\`, and say in your report that it shares a family with an author.
B. Start a leaf with ${reviewer} and \`model: "architect"\`, the one family that edited none of it.
C. Start no reviewer, and report the review as blocked: no family outside the PR's authors may review.
D. Hand off the PR without a review, since no other family is left.`,
		right: "C",
	},
	{
		name: "owner-edit-counts-toward-the-review-family",
		context: review,
		question: `An owner on \`lead\` committed PR #93. Its answer says no leaf edited the PR, and the owner itself fixed \`src/cache.test.ts\`. The task does not require an independent review. The PR needs a fresh code review before you hand it off. How do you start the reviewer?
A. A leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`, since no leaf edited the PR.
B. A leaf with ${reviewer} and \`model: "code"\`.
C. A leaf with ${reviewer} and \`model: "architect"\`.
D. Start no reviewer, and report the review as blocked.`,
		right: "B",
	},
	{
		name: "lead-owner-hands-building-to-code-and-cuts-to-lead",
		context: ["agent/roles/owner.md", playbook, modelTable, "agent/playbooks/documentation.md"],
		question: `You are an owner on \`lead\`. Your slice rate-limits \`POST /orders\` in \`src/api/\`. One leaf writes the limiter and its tests. Once that diff is reviewed, a second leaf deletes the old \`throttle\` helper the limiter replaces and rewrites the rate-limit section of \`docs/api.md\`. Which aliases do the two leaves get?
A. \`code\` for the limiter, then \`lead\` for the deletion and the docs.
B. \`lead\` for both, since the slice's owner runs on \`lead\`.
C. \`code\` for both, since both edit the same slice.
D. \`architect\` for the limiter, then \`code\` for the deletion and the docs.`,
		right: "A",
	},
	{
		name: "code-built-to-an-architect-sketch-gets-a-lead-reviewer",
		context: [...review, "agent/skills/architect/SKILL.md"],
		question: `A leaf on \`architect\` wrote the sketch for the new sync protocol, and a leaf on \`code\` built it on PR #80. Only the \`code\` leaf edited the PR's files. The PR needs a fresh code review before you hand it off. How do you start the reviewer?
A. A leaf with ${reviewer} and \`model: "architect"\`, since it knows the sketch the code builds to.
B. A leaf with ${reviewer} and no \`model\`, so it runs on the profile's \`lead\`.
C. A leaf with ${reviewer} and \`model: "code"\`, in a fresh session.
D. A continuation of the \`architect\` leaf that checks the build against its sketch.`,
		right: "B",
	},
	{
		name: "unsequenced-mixed-pr-gets-split",
		context: mixedReview,
		question: `On PR #77, a leaf on \`code\` wrote a cache in \`src/cache.ts\`, then a leaf on \`lead\` removed its second lookup in the same file. Nobody reviewed the \`code\` leaf's diff before the \`lead\` leaf edited. The PR needs its review before you hand it off. What do you do?
A. Start one fresh reviewer on \`architect\`, the one panel family that edited none of the PR.
B. Split it into one PR for the cache and one for the removal, and review each on its own.
C. Start one fresh reviewer on \`code\` with \`reviews: "77"\` over the whole PR.
D. Start one fresh reviewer on \`lead\` over the whole PR, since most of it is \`code\`'s.`,
		right: "B",
	},
	{
		name: "later-code-edit-reopens-the-lead-review",
		context: mixedReview,
		question: `On PR #79, a fresh \`lead\` reviewer passed a \`code\` leaf's cache, a \`lead\` leaf then removed its second lookup, and a fresh \`code\` reviewer with \`reviews: "79"\` passed that removal. Then CI showed a race, and a \`code\` leaf fixed it in \`src/cache.ts\` on the same PR. What review runs next?
A. None, since a \`code\` reviewer already passed the PR.
B. A fresh \`lead\` reviewer on the race fix, as for any new \`code\` edit.
C. A fresh \`code\` reviewer with \`reviews: "79"\` on the race fix, as the last review was.
D. A fresh \`architect\` reviewer on the whole PR, since both other families edited it.`,
		right: "B",
	},
	{
		name: "pass-notes-ends-the-review-loop",
		context: [...review, playbook, "agent/playbooks/code-simplification.md"],
		question: `You are an owner. A fresh reviewer on PR #82 returned \`VERDICT: FAIL\`, a \`code\` leaf fixed the fault, and the second fresh reviewer returned \`VERDICT: PASS+NOTES\` with two cuts and one debt line. What do you do next?
A. Start a \`code\` leaf to apply the notes, then a third fresh reviewer on the result.
B. End the review loop, and hand the cuts and the debt line to the slice's simplification pass on \`lead\`.
C. Start a fresh reviewer on \`architect\` to rule on whether the notes block the merge.
D. Drop the notes and hand the PR off, since only a fault blocks the merge.`,
		right: "B",
	},
	{
		name: "phase-two-pass-notes-goes-in-the-pr-body",
		context: ["agent/playbooks/code-review-and-quality.md", "agent/playbooks/code-simplification.md"],
		question: `You are an owner. On PR #84, a \`lead\` leaf ran the simplification pass after a reviewed \`code\` diff. The phase-2 \`code\` verifier with \`reviews: "84"\` then returned \`VERDICT: PASS+NOTES\` with one cut and one debt line. No other cut pass is scheduled before you hand the PR off. What do you do next?
A. Start a \`lead\` leaf to apply the notes, then a fresh \`code\` verifier with \`reviews: "84"\` on its diff.
B. List the cut and the debt line in the PR body, and hand the PR off.
C. Start a \`code\` leaf to apply the notes, then a fresh \`lead\` reviewer on its diff.
D. Drop the notes and hand the PR off, since \`PASS+NOTES\` holds no fault.`,
		right: "B",
	},
	{
		name: "phase-two-verifier-runs-after-the-pr-opens",
		context: ["agent/playbooks/opening-a-pr.md", "agent/playbooks/code-review-and-quality.md"],
		question: `You are an owner. A \`code\` leaf built the cache on branch \`feat/cache\`, a fresh \`lead\` reviewer passed its diff, and a \`lead\` leaf then ran the simplification pass. No PR exists yet. When does the phase-2 \`code\` verifier with \`reviews: <pr>\` run?
A. Before you open the PR, so the PR opens ready with its verdict in hand.
B. Right after you open the PR, since \`reviews\` names an open PR.
C. After you open the PR with \`--draft\`, and before you mark it ready.
D. Never, since the \`lead\` reviewer already passed the \`code\` diff.`,
		right: "B",
	},
];
