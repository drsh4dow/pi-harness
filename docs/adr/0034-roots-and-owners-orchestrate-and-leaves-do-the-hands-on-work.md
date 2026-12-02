# Roots and owners orchestrate, and leaves do the hands-on work

This amends ADR 0006, which gives every owner playbooks and the `delegate` tool and calls an owner a delegate handed a slice "to build, verify, commit and report on". A root or an owner is now an **orchestrator**. It reads and searches, runs the playbook and keeps its steps, writes briefs, judges each answer against the real artifact, does the git and `gh` work on branches and PRs, and writes its own state. Every hands-on step goes to a leaf: an edit or write of any other file, and any run of a build, test, check, scenario, measurement or review. The rule sits once, in the first guideline of the `delegate` tool, which only orchestrators get, and the harness refuses an orchestrator's `edit` or `write` of another file.

The human adopted upstream poteto-mode's model, where "the chat that receives `/poteto-mode` owns the playbook, the todo list, and every Task spawn" and its delegates do the work (`cursor/plugins`, `pstack/agents/poteto-agent.md`). The old guideline kept "work of a handful of tool calls" with the agent, and that exception swallowed the rule. All four owners of PRs #285 and #286 wrote and committed their own code and started 0 delegates, though the Feature playbook says "Hand code-writing to a delegate". Their session files show it: edits through `edit`, `write`, a codemode script or `python3` in bash, and 1 to 8 `git commit` calls each.

The same change lets the root take every reversible external action without asking: a ticket update, an issue or PR comment, pushing a work branch, opening a PR, starting an eval. In the human's words: "I agree on allowing external actions with the exception of sending messages to coworkers or users." A message to a coworker or a user joins force-push to a shared branch, deploys and data deletion on the Always-pause list. A merge into a shared branch still waits for the human's word or a grant, per ADR 0009. A delegate still publishes only what its task message names.

## Considered options

- **Keep the handful-of-calls exception and tighten its wording.** Rejected. The Feature playbook already said to hand code-writing to a delegate, and four of four owners did not. A size threshold leaves every small edit to the orchestrator's judgment, and each one stayed in its hands.
- **The rule as prompt text alone.** Rejected. ADR 0006 records that a rule held when the harness ran it and failed when an agent had to remember it.
- **A fresh delegate for every task, as poteto-mode spawns.** Rejected by the human earlier. A parent may still continue a delegate in its own session.
- **Ask before a ticket update or a comment, as before.** Rejected by the human. A comment or a ticket update can be edited or deleted, and waiting on the human for one stalled reversible work.

## Consequences

- Every edit costs a leaf's start and answer. A one-line fix takes a brief and a judgment where it took one call.
- A leaf's check receipt is the orchestrator's evidence. The orchestrator reads the diff and commits it.
- An edit made through bash or inside a codemode script escapes the harness's refusal. One owner of #286 made all of its edits through `python3` in bash.
