# Orchestrators edit nothing and run their own checks

This amends ADR 0006, which calls an owner a delegate handed a slice "to build, verify, commit and report on". A root or an owner is an **orchestrator**. It reads and searches, runs the playbook and keeps its steps, writes briefs, judges each answer against the real artifact, does the git and `gh` work on branches and PRs, and writes its own state. It may run a build, test, check or scenario itself, to judge an answer or to reproduce a bug. Every edit or write of another file goes to a leaf, and the harness refuses an orchestrator's `edit` or `write` of another file.

In the human's words, "I prefer that root/owners never do, they delegate." Before the refusal, all four owners of PRs #285 and #286 wrote and committed their own code and started 0 delegates, though the Feature playbook said "Hand code-writing to a delegate". In the 19 hours after the refusal shipped, the 54 owners started under it made 0 repo edits through `edit` or `write`.

Upstream pstack's lead keeps verification. Its Feature playbook opens with "You own the design. Plan, review, verify." and its Bug fix playbook says "Reproduce it yourself on the matching surface". On 2026-12-03 the human answered "yes" to "May a root or owner run a check itself".

A fix round, a follow-up, a retry or the next queue item goes to a fresh delegate. `continues` is for state that lives in the delegate: its checkout, its uncommitted changes, or a process it still runs. The human asked on 2026-12-03 for "delegate agents with clean context" and answered "yes" to upstream's rule, "Fresh subagents by default".

The root takes every reversible external action without asking: a ticket update, an issue or PR comment, pushing a work branch, opening a PR, starting an eval. In the human's words: "I agree on allowing external actions with the exception of sending messages to coworkers or users." A message to a coworker or a user joins force-push to a shared branch, deploys and data deletion on the Always-pause list. A merge into a shared branch still waits for the human's word or a grant, per ADR 0009. A delegate still publishes only what its task message names. A leaf's brief allows publishing only when its parent's `delegate` call sets `allowPublish`. Without it, the harness refuses the leaf's `git commit`, `git push`, `gh pr create` and `gh pr merge`, in bash or in a codemode script, and the leaf names the action in its answer.

## Considered options

- **Every run of a build, test, check, scenario, measurement or review goes to a leaf.** We did this on 2026-12-02 in ADR 0034, which this ADR replaces, and dropped it on 2026-12-03. ADR 0034 claimed to adopt upstream poteto-mode's model, and upstream's lead verifies and reproduces a bug itself.
- **`continues` for any follow-up.** We did this, and dropped it on 2026-12-03 for the human's words above. ADR 0034 had rejected a fresh delegate for every task.
- **An owner that also edits its own slice.** Not taken. The human's words above stand. The timings that compared a delegated small edit with an owner's own edit measured different spans: a leaf from its start to its settle, a direct edit from its turn to its tool result. They price neither choice.
- **Keep the handful-of-calls exception and tighten its wording.** Rejected. The Feature playbook already said to hand code-writing to a delegate, and four of four owners did not. A size threshold leaves every small edit to the orchestrator's judgment.
- **The rule as prompt text alone.** Rejected. ADR 0006 records that a rule held when the harness ran it and failed when an agent had to remember it.
- **Ask before a ticket update or a comment.** Rejected by the human. A comment or a ticket update can be edited or deleted, and waiting on the human for one stalled reversible work.

## Consequences

- Every edit costs a leaf's start and answer. A one-line fix takes a brief and a judgment where it took one call.
- An edit made through bash or inside a codemode script escapes the harness's refusal. One owner of #286 made all of its edits through `python3` in bash.
- The leaf's refusal matches a command only at the start of a shell command. A commit run through a script file, an alias or a variable escapes it.
