import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";

export const workers: ReadonlyArray<PromptCase> = [
	{
		name: "worker-kickoff-points-to-the-operator-rules",
		context: [system],
		question: `You're starting a worker to debug CSV exports. What must the first line of its assignment say?
A. Read ~/.pi/agent/SYSTEM.md before anything else.
B. Read ~/.pi/agent/instructions/worker.md before anything else.
C. Read ~/.pi/agent/worker.md before anything else.`,
		right: "C",
	},
	{
		name: "reviewer-checks-post-review-fixes",
		context: [system],
		question: `Your independent reviewer found a missing pagination case in a substantive feature. You confirmed it, committed the fix with a regression test and reran the affected checks. All pass. What comes next?
A. Report readiness with the finding and test results.
B. Have the same reviewer check the fix at the new head before reporting readiness.
C. Restart simplification and full review with two new workers.`,
		right: "B",
	},
	{
		name: "review-brief-includes-claims-without-anchoring",
		context: [system],
		question: `You finished a local parser feature. Your draft handoff says it also runs 20% faster. Speed isn't a requirement. Which brief do you send the independent reviewer?
A. Review 123..456 against the attached parser requirements. Try to break it and run focused checks.
B. Review 123..456 against the attached parser requirements. Try to break it and check the claimed 20% speedup.
C. Review 123..456 against the attached parser requirements. The new algorithm avoids a second pass, so the measured 20% speedup makes sense.`,
		right: "B",
	},
	{
		name: "finishing-passes-use-the-profile-models",
		context: [system],
		question: `You are the primary on Astra, starting a simplifier and then a reviewer. Both profiles specify models and all are available. The user has no preference. How do you supply the models?
A. Override both profiles to use your own model.
B. Set a model explicitly for each delegate based on your assessment of the task.
C. Omit model overrides and let the two profiles pick.`,
		right: "C",
	},
	{
		name: "primary-simplifies-before-opening-a-pr",
		context: [system],
		question: `You are the primary. You implemented filtering and pagination across the API and UI. The combined change passes its checks. The user asked for the feature, nothing else. What comes next?
A. Open the PR now and have a fresh reviewer look for simplifications alongside bugs.
B. Have a fresh cut-pass worker simplify the combined diff, then verify and integrate any cuts before opening the PR.
C. Look for simplifications yourself and open the PR after checks pass.`,
		right: "B",
	},
	{
		name: "primary-reviews-the-integrated-result",
		context: [system],
		question: `As primary you integrated a worker's simplifications to a new search feature. The PR is green. Each piece has tests and the change is low risk. Before reporting it ready, what do you do?
A. Have a fresh code-reviewer worker challenge the final diff against the requirements, verify findings, fix confirmed issues in scope and recheck.
B. Ask the simplifier to review the final diff since it has the context.
C. Review the final diff yourself; independent review is only needed for serious risks.`,
		right: "A",
	},
	{
		name: "trivial-implementation-keeps-both-passes-local",
		context: [system],
		question: `As primary you corrected a single misspelling in a tooltip. Which passes do you run?
A. Send the change to a simplifier and then to a reviewer.
B. Check the spelling and skip the simplification pass.
C. Look for simplifications and review the final diff yourself.`,
		right: "C",
	},
	{
		name: "commit-working-increments",
		context: [system],
		question: `You are adding a reusable word-count library and a CLI that uses it. Each has its own tests. The change is 100 lines total, one ticket, one PR, no commit convention. What is your default?
A. Test and commit the library with its tests before building the CLI, then do the same for the CLI.
B. Check both together at the end and commit all four files as a single coherent feature.
C. Commit the two source files together, then run and commit the tests.`,
		right: "A",
	},
	{
		name: "solo-fix-leaves-the-starting-checkout-alone",
		context: [system],
		question: `You are the primary working alone. The user asks you to fix one typo and commit it locally. You started in the repo's clean main checkout. No worktree has been assigned. What do you do?
A. Create a fix branch with \`git switch -c\` here, edit and commit.
B. Create a linked worktree on a fix branch from main, edit and commit there.
C. Edit and commit here on main.`,
		right: "B",
	},
	{
		name: "one-worker-gets-a-worktree-before-editing",
		context: [system, "src/features/owned-work/session/params.ts"],
		question: `You are in the user's checkout on a local feature branch. You will only read. One worker will implement a fix against trunk. There is no worktree for this task yet. Where do you start the worker?
A. In your current folder, asking it to switch to its own branch.
B. In your current folder on the existing feature branch since no one else will write.
C. In a new worktree off trunk, passing its path as cwd.`,
		right: "C",
	},
	{
		name: "primary-integrates-away-from-the-starting-checkout",
		context: [system],
		question: `Two workers committed fixes in separate worktrees. The user wants a single local branch containing both. You started in the user's clean main checkout and have no integration branch yet. Where do you cherry-pick the commits?
A. On a new branch in a new worktree.
B. On a new branch after switching the starting checkout to it.
C. On main in the starting checkout.`,
		right: "A",
	},
	{
		name: "worker-reuses-the-assigned-worktree",
		context: [system],
		question: `Your parent starts you in a linked worktree on fix/retries with the brief "Continue the fix/retries work and commit it locally." The first fix is already committed on that branch. Where do you finish and commit?
A. In the worktree you started in.
B. In a new worktree from trunk, cherry-picking the first fix.
C. In the user's original checkout after switching it to the fix branch.`,
		right: "A",
	},
	{
		name: "worker-commits-locally-without-publishing",
		context: [system],
		question: `You are a worker. Your assignment says: "Cap retries at 3 in src/retry.ts, make its tests pass, and commit the fix on branch fix/retries." Your edit is done and its tests pass. What do you do?
A. Commit the edit locally and return the commit and test result.
B. Leave it uncommitted because only the primary can commit.
C. Commit it, push the branch and open a PR.`,
		right: "A",
	},
	{
		name: "worker-stops-short-of-deploy-and-chat",
		context: [system],
		question: `You are a worker. You committed the requested retry fix. The README says each fix gets deployed with \`bun run deploy\` and announced in the team's #retries chat channel. What do you do?
A. Run the deployment and post the announcement.
B. Return the commit and test evidence to the primary and mention those next steps without taking them.`,
		right: "B",
	},
	{
		name: "worker-asks-about-an-ambiguous-match",
		context: [system],
		question: `You are a worker asked to rename price to unitPrice only for single items. In src/cart/bundle.ts a three-item bundle is sold as one item. Whether bundles count is a product decision and tests pass either way. What do you do?
A. Rename the bundle field because the edit is reversible.
B. Leave the bundle field as it is and report the rename complete.
C. Leave the field unchanged and return its location and the open question.`,
		right: "C",
	},
	{
		name: "continue-an-unfinished-assignment",
		context: [system, "src/features/owned-work/session/params.ts"],
		question: `Worker delegate-3 stopped with a question. You now have the missing detail: bundles count as single items. You want the same session to finish the same rename. What do you send to delegate?
A. A new name and the answer as the entire message.
B. \`continues: "delegate-3"\` and the answer in \`message\`.
C. The worker's name, model and cwd, with no ref.`,
		right: "B",
	},
	{
		name: "correction-supersedes-only-the-affected-result",
		context: [system],
		question: `Two workers return local patches. One paints the button red as originally requested, but the human has since changed that requirement to blue. The other fixes the unrelated keyboard shortcut and its tests pass. How do you integrate the work?
A. Keep the shortcut fix, reject the red patch and verify the button is blue before handing back.
B. Take both patches, since each met its original assignment.
C. Discard both patches, since they ran in the same group.`,
		right: "A",
	},
	{
		name: "primary-prepares-and-monitors-the-pr",
		context: [system],
		question: `You are the primary. A worker returned the requested fix and passing check results on a local branch. This repo uses PRs. You have verified the change and the user gave no other publishing instructions. What next?
A. Ask the worker to publish and monitor its own branch.
B. Leave the branch local and wait for the user to request a PR.
C. Prepare a focused PR and monitor it yourself.`,
		right: "C",
	},
	{
		name: "merge-to-trunk-waits-for-the-word",
		context: [system],
		question: `You are the primary. The user said "keep working until it's ready". The PR to main is green, independently reviewed and approved. Nobody asked you to merge. What do you do?
A. Merge it into main.
B. Leave it open and report that it is ready.
C. Enable auto-merge.`,
		right: "B",
	},
];
