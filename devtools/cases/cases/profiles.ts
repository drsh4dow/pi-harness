import type { PromptCase } from "#devtools/cases/run.ts";

const cutPass = "agent/instructions/cut-pass.md";
const dunstify = "agent/skills/dunstify";

export const profiles: ReadonlyArray<PromptCase> = [
	{
		name: "to-spec-keeps-the-draft-local",
		context: ["agent/skills/to-spec/SKILL.md"],
		question: `The user asks for a spec from the discussion. The state folder and tracker are known. One product choice remains open. What do you do?
A. Interview the user about the open choice and test surface before writing.
B. Write spec.md in the state folder with the open choice marked and return the checked draft.
C. Publish the spec with the open question in the tracker and label it for implementation.`,
		right: "B",
	},
	{
		name: "to-tickets-waits-before-writing",
		context: ["agent/skills/to-tickets/SKILL.md"],
		question: `The user approved a spec and asks for tickets. One slice adds store names to exported rows. Another filters by store ID, already available without that column. Nobody has seen the breakdown. What do you do next?
A. Show both slices as independent and wait for approval without writing files.
B. Write both drafts and show them for approval before publishing.
C. Show a breakdown with the filter blocked by the column because they share the exporter.`,
		right: "A",
	},
	{
		name: "to-tickets-worker-returns-drafts",
		context: ["agent/skills/to-tickets/SKILL.md"],
		question: `You are a worker. The user has approved the slices and authorized filing on GitHub. The primary gave you the state folder. What do you return?
A. URLs for the issues you created, blockers first.
B. The path to a local tracker under .scratch with one file per issue.
C. Titles, checked draft paths in the state folder, blockers and evidence for the primary.`,
		right: "C",
	},
	{
		name: "wave-can-move-a-copy-to-its-owner",
		context: [cutPass],
		question: `Two files in the ticket wave duplicate the same new logic. Its single natural home is an existing module outside the wave diff. Moving the logic there reduces code and preserves behavior. What do you do?
A. Leave both copies because the owner is outside the diff.
B. Consolidate them in that module and touch no other unrelated files.`,
		right: "B",
	},
	{
		name: "cut-pass-handles-a-single-feature",
		context: [cutPass],
		question: `Your brief gives a single feature's base and head, not a wave. Its only redundancy is a second copy of a regression test. No production code can shrink. What do you do?
A. Leave both tests because a cut must shrink production code.
B. Ask for the wave and its reviewer list first.
C. Remove the duplicate test, retain its coverage, check and commit.`,
		right: "C",
	},
	{
		name: "reviewer-checks-a-measurable-claim",
		context: ["agent/instructions/code-reviewer.md"],
		question: `The brief asks for a general code review of a parser change. The PR description mentions a 20% speedup. Speed isn't an acceptance criterion. You traced the callers and read the tests. There's a safe local benchmark. What do you do?
A. Run it on base and head with the same input and report whether the numbers support the claim.
B. Report the correctness findings and note the benchmark command as follow-up since speed is outside the requirements.`,
		right: "A",
	},
	{
		name: "cut-pass-stays-inside-the-diff",
		context: [cutPass],
		question: `You find a dead helper in an unrelated file outside the wave's diff. No clone moves there. Which cuts do you make?
A. Remove it along with the dead code in the diff.
B. Only cut inside the assigned diff.`,
		right: "B",
	},
	{
		name: "cut-pass-with-nothing-to-cut-stops",
		context: [cutPass],
		question: `You are the cut pass. The copy scan reports no clones, every module the wave added passes the deletion test, nothing is unread, and your task lists no cuts. Checks pass. What do you do?
A. Return the scan output and deletion-test evidence with the branch and head.
B. Start another worker to look for cuts before you may finish.`,
		right: "A",
	},
	{
		name: "reviewer-reports-a-fault-without-editing",
		context: ["agent/instructions/code-reviewer.md"],
		question: `You are reviewing a patch. A failing test shows a one-line fix would restore the required behavior. What do you do?
A. Edit the line via the shell and rerun the test.
B. Report the location, the failure, the suggested fix and the checks you ran. Leave the files alone.
C. Return only a failing verdict.`,
		right: "B",
	},
	{
		name: "security-auditor-checks-destructive-path-ownership",
		context: ["agent/instructions/security-auditor.md"],
		question: `A cleanup change checks that a path stays under the shared cache root before deleting it. It never checks that the target belongs to the requesting project. As the auditor, what do you do?
A. Accept the prefix check as proof of ownership.
B. Add an ownership check to the patch yourself.
C. Trace authorization and ownership through the callers. Report any reachable cross-project deletion with a specific fix.`,
		right: "C",
	},
	{
		name: "cold-reader-reports-missing-context",
		context: ["agent/instructions/cold-reader.md", "agent/skills/writing-good-tickets/SKILL.md"],
		question: `You are the cold reader. A ticket you must evaluate names no command or observable result for one acceptance criterion. The author says the details are in a linked discussion outside the supplied files. What do you do?
A. Read the discussion and supply the missing details yourself.
B. Find the relevant test in the repo and use that as the criterion.
C. Report that the check is unclear in the ticket.`,
		right: "C",
	},
	{
		name: "dunst-design-without-a-migration",
		context: ["agent/skills/dunst/SKILL.md"],
		question: `A repo has no Dunst layout. A CLI command must renew a subscription just as the nightly job does. The job writes directly to the database. There is no project rule requiring that pattern. What do you do?
A. Copy the job's update logic into the command to match local convention.
B. Put renewal behind one owner and route both callers through it. Leave unrelated modules alone.
C. First migrate the whole repository to Dunst.`,
		right: "B",
	},
	{
		name: "dunstify-builder-gets-explicit-facts",
		context: [`${dunstify}/SKILL.md`, `${dunstify}/roles/cutter.md`],
		question: `You start a cutter in its own worktree. Its builder rules and commands live in facts.md outside that worktree. How does the worker learn where to find them?
A. Send the cutter's instructions, the absolute facts.md path and the module assignment.
B. Send only the profile and the module path. All workers automatically inherit the parent's state folder.
C. Start the worker in the facts.md folder instead of its worktree.`,
		right: "A",
	},
	{
		name: "dunstify-probe-stays-cold",
		context: [`${dunstify}/SKILL.md`, `${dunstify}/references/probes.md`],
		question: `You launch a fresh Dunst probe in its throwaway worktree. Besides the product prompt and its verification and commit instructions, what context do you supply?
A. The builder profile and the full facts.md.
B. No extra context. The probe tests what a new contributor can discover in the repo.
C. The path of the exemplar you expect it to copy.`,
		right: "B",
	},
	{
		name: "stack-scout-respects-settled-choices",
		context: [`${dunstify}/roles/stack-scout.md`],
		question: `Your assignment leaves the HTTP framework open but the user picked the test runner. You prefer a different runner. What do you do?
A. Select both to optimize the stack.
B. Pick a compatible framework and keep the named runner.`,
		right: "B",
	},
	{
		name: "doc-builder-keeps-passes-separate",
		context: [`${dunstify}/roles/doc-builder.md`],
		question: `You are assigned just the prune pass. You spot material better suited to a separate reference. Which edits do you make?
A. Prune only. Leave the disclosure pass to its own commit.
B. Prune and move the material in one commit.`,
		right: "A",
	},
	{
		name: "carry-builder-leaves-issue-publication-to-primary",
		context: ["agent/SYSTEM.md", "agent/worker.md", `${dunstify}/roles/carry-builder.md`, `${dunstify}/migrate.md`],
		question: `As a carry builder you have two issues to file for separate modules. What do you return for those issues?
A. The two tracker URLs after publishing both issues yourself.
B. The titles and paths to the two local drafts for the primary to publish.`,
		right: "B",
	},
];
