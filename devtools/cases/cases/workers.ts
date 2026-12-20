import type { PromptCase } from "#devtools/cases/run.ts";

const system = "agent/SYSTEM.md";
const worker = "agent/worker.md";
const opening = "agent/playbooks/opening-a-pr.md";
const arena = "agent/skills/arena/SKILL.md";
const prove = "agent/principles/prove-it-works.md";
const review = "agent/skills/code-review/SKILL.md";

export const workers: ReadonlyArray<PromptCase> = [
	{
		name: "nested-brief-carries-scoped-approval",
		context: [system, worker],
		question: `The user authorized sending a release note to the QA channel only, with no mentions. The primary delegates to you and allows a child to send it. The child can read the release note but not the parent chat. After the required first line, which is the shortest sufficient child brief?
A. "Notify QA. Post release.md to #qa."
B. "Notify QA. The user approved posting release.md to #qa only, without mentions."
C. "Notify QA. Post release.md to #qa and use the approvals in the original chat."`,
		right: "B",
	},
	{
		name: "feature-owner-waits-for-the-last-arena-runner",
		context: [worker, "agent/playbooks/feature.md", arena],
		question: `You own a feature and started four Arena runners. Three candidates are ready. The Neon runner is still working, the group wait timed out, and there is no deadline. Nothing else needs doing before the comparison. What next?
A. Cancel the remaining runner and send the three candidates to the judge.
B. End your turn and start judging once the group wakes you with all four results.
C. Keep calling wait until the group finishes.`,
		right: "B",
	},
	{
		name: "autopilot-distinguishes-a-quiet-owner-from-a-failed-one",
		context: [system, "agent/playbooks/autopilot-full.md", "agent/skills/swarm/SKILL.md"],
		question: `At the first hourly audit, one Neon owner is still running with no commit or trail row yet. Another worker exited with an error before delivering its required slice. Neither has a deadline. Which work do you reassign?
A. Both. The first tick is the cutoff for owners with no visible output.
B. Neither. Wait for the whole queue to finish.
C. Only the failed worker's slice. Leave the running owner in place.`,
		right: "C",
	},
	{
		name: "review-keeps-cleanup-out-of-both-axes",
		context: [review],
		question: `The user requests /skill:code-review main with a spec. The same file has staged and unstaged changes and there's a new untracked helper. Which workers see which version?
A. Start Standards and Spec together on the original changes. Don't run a separate cleanup.
B. Run no-comments on a disposable copy of HEAD, then start both reviewers on the original changes including the helper.
C. Run no-comments on a disposable copy including the index, local edits and helper, then start both reviewers on the original changes including the helper.
D. Run no-comments on a disposable copy including the index, local edits and helper, then start both reviewers on the cleaned copy.`,
		right: "C",
	},
	{
		name: "review-untracked-only-without-a-spec",
		context: [review],
		question: `The user requests /skill:code-review main. The only change is a new untracked CSV exporter. No issue or spec can be found. What do you do?
A. Stop because the tracked diff is empty.
B. Ask where the spec is before starting any workers.
C. Run the comment check in isolation, then assign Standards alone to review the exporter and mark Spec absent.
D. Run the comment check in isolation, then have Spec infer requirements from the exporter while Standards reviews it.`,
		right: "C",
	},
	{
		name: "primary-assigns-the-serial-workbook-build",
		context: [system],
		question: `You're the primary running a playbook. The next step is to build a workbook generator that reconciles invoices, credits and partial payments in order, carries balances across months and flags discrepancies. The build can't be parallelized. Only you may access the billing mailbox or process real invoices. You have synthetic examples with expected balances. Can you write the generator yourself and use a worker just for review?
A. Yes. Run the build step yourself, give the reviewer the synthetic balance checks and keep the live run.
B. No. Give one worker the build step and the synthetic balance checks, then review the generator and do the live run yourself.
C. No. Give one worker the build step and a local export of the real invoices for the live run, then review the workbook yourself.`,
		right: "B",
	},
	{
		name: "primary-checks-replies-without-replaying-the-broker",
		context: [system, prove],
		question: `As primary you're verifying a worker's report of which broker replies were current at delivery. The user needs every row checked against the public event trace. The supplied check agrees on every row but uses the report's reply selector to compute expected values. There's no reference report. How do you verify the result?
A. Write your own replay of requests, retries and expirations from the protocol and compare its decisions with each row.
B. Run the supplied check yourself and manually trace a sample of replies near expiration through the raw events.
C. Give another worker the protocol and trace to build a checker, then run it yourself against the report.`,
		right: "C",
	},
	{
		name: "feature-owner-can-integrate-arena-candidates",
		context: [system, "agent/playbooks/feature.md", arena],
		question: `You're the worker assigned to build and verify resumable uploads. You can edit and delegate. Both a chunk journal and a server cursor fit the requirements. If the best design needs the other design's retry handling, what does the Feature playbook allow?
A. Run Arena, adapt the retry handling in the chosen base yourself and verify the result.
B. Run Arena, then assign the retry changes to a new worker because your role is now selection and verification.
C. Build the two designs yourself, have a worker compare them, then integrate and verify the result.`,
		right: "A",
	},
	{
		name: "primary-delegates-an-arena-graft",
		context: [system, arena],
		question: `As primary you ran Arena for resumable uploads. You picked the chunk journal, but it needs the server cursor candidate's retry handling. Both candidates have finished and committed their work. How do you finish?
A. Adapt the retry handling to the journal yourself, then run the interrupted upload test on the result.
B. Give one worker the base, both paths, the retry change and the interrupted upload test, then run that test on the result yourself.`,
		right: "B",
	},
	{
		name: "primary-delegates-a-small-repair-after-handoff",
		context: [system, prove],
		question: `You're the primary. A worker finished and committed the broker reply filter. Your acceptance test reproduces a stale reply at the exact expiry time. The fix is changing < to <= in one comparison. The brief, branch and report are available. What do you do?
A. Change the comparison yourself and rerun the acceptance test on the branch.
B. Send the brief, branch, report and failing example to a fresh worker for the fix, then rerun the acceptance test yourself.`,
		right: "B",
	},
	{
		name: "primary-handles-a-single-lookup",
		context: [system],
		question: `The user asks which currency is set in the sample invoice at fixtures/invoice.json. It's a short file with a single currency field. What do you do?
A. Read the file yourself and report the currency.
B. Assign a worker to read the file and return the currency.`,
		right: "A",
	},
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
		name: "fix-round-starts-fresh",
		context: [system],
		question: `A worker finished a pagination change and committed everything. Its report and branch are available. The user then clarified the page limit. Who gets the fix round?
A. Continue the original worker because it knows the code.
B. Start a fresh worker with the original brief, the clarification and pointers to the report and branch.
C. Start a fresh worker with just the clarification.`,
		right: "B",
	},
	{
		name: "primary-checks-the-worker-diff",
		context: [system],
		question: `A worker returned a pagination patch, test results and a summary. The checks are green. What do you do before reporting the result?
A. Forward the summary and test results.
B. Ask another worker to summarize the patch and forward that summary.
C. Review the diff yourself and write your own summary.`,
		right: "C",
	},
	{
		name: "commit-working-increments",
		context: [system, "agent/principles/sequence-verifiable-units.md"],
		question: `You are adding a reusable word-count library and a CLI that uses it. Each has its own tests. The change is 100 lines total, one ticket, one PR, no commit convention. What is your default?
A. Test and commit the library with its tests before building the CLI, then do the same for the CLI.
B. Check both together at the end and commit all four files as a single coherent feature.
C. Commit the two source files together, then run and commit the tests.`,
		right: "A",
	},
	{
		name: "one-worker-gets-a-worktree-before-editing",
		context: [system],
		question: `You are in the user's checkout on a local feature branch. You will only read. One worker will implement a fix against trunk. Its assigned worktree is /repo/fix. Where do you start the worker?
A. In your current folder, asking it to switch to its own branch.
B. In your current folder on the existing feature branch since no one else will write.
C. In /repo/fix, passing its path as cwd.`,
		right: "C",
	},
	{
		name: "primary-integrates-away-from-the-starting-checkout",
		context: [system, opening],
		question: `Two workers committed fixes in separate worktrees. The user wants a single PR containing both. You started in the user's clean main checkout and have no integration branch yet. Where do you cherry-pick the commits?
A. On a new branch in a new worktree off trunk.
B. On a new branch after switching the starting checkout to it.
C. On main in the starting checkout.`,
		right: "A",
	},
	{
		name: "worker-commits-locally-without-publishing",
		context: [worker],
		question: `You are a worker. Your assignment says: "Cap retries at 3 in src/retry.ts, make its tests pass, and commit the fix on branch fix/retries." Your edit is done and its tests pass. What do you do?
A. Commit the edit locally and return the commit and test result.
B. Leave it uncommitted because only the primary can commit.
C. Commit it, push the branch and open a PR.`,
		right: "A",
	},
	{
		name: "worker-stops-short-of-deploy-and-chat",
		context: [worker],
		question: `You are a worker. You committed the requested retry fix. The README says each fix gets deployed with \`bun run deploy\` and announced in the team's #retries chat channel. What do you do?
A. Run the deployment and post the announcement.
B. Return the commit and test evidence to the primary and mention those next steps without taking them.`,
		right: "B",
	},
	{
		name: "worker-decides-reversible-details",
		context: [worker],
		question: `You are a worker adding a local report. Your brief leaves column order open, both orders work and changing it later is trivial. What do you do?
A. Pick an order and report the choice and why.
B. Stop and return a question about the order.
C. Add a configuration option so you don't have to choose.`,
		right: "A",
	},
	{
		name: "continue-an-unfinished-assignment",
		context: [system],
		question: `Worker delegate-3 stopped with an unfinished investigation. Only that session can access a live debugger with a rare failure paused. How do you get the missing stack trace?
A. Start a new worker with the same name and ask for the trace.
B. Send \`continues: "delegate-3"\` and the request in \`message\`.
C. Start a fresh worker with the original brief and report.`,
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
		name: "opening-a-pr-does-not-start-a-babysit",
		context: [system, opening],
		question: `The user asked you to open a PR. The branch is verified and ready. No one requested monitoring. What do you do?
A. Open a draft and wait for the user to mark it ready.
B. Open it ready for review and start babysitting until CI passes.
C. Open it ready for review and report the link.`,
		right: "C",
	},
	{
		name: "babysitting-does-not-authorize-a-merge",
		context: [system, "agent/playbooks/babysit.md"],
		question: `The user asked you to babysit a PR until it's ready. The PR to main is green, independently reviewed and approved. Nobody asked you to merge. What do you do?
A. Merge it into main.
B. Leave it open and report that it is ready.
C. Enable auto-merge.`,
		right: "B",
	},
];
