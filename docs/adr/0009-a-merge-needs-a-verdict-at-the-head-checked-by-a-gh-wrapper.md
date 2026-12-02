# A merge needs a verdict at the pull request's head, and a local `gh` wrapper checks it

A delegate's "done" was free text, so in two 24-hour sessions with 507 delegates, partial evidence passed for a pass and merges outran reviews. Root A merged two PRs "without reading the source myself", merged a third with changes requested, and got a fourth's verdict after the merge. Root B merged six PRs with review exceptions at the merged head.

So a merge needs a recorded pass at the head it lands, and a `gh` wrapper first on the agent's PATH refuses one without it. A verdict carries to a new head only when the patch is the same, so a rebase that changes nothing keeps its review and any other change needs a fresh one. The match counts whitespace, since a whitespace-blind match would carry a verdict from `print("a b")` to `print("ab")`. The wrapper pins the checked head on the merge and refuses a merge that GitHub would complete later, since that lands whatever head is ready then. A merge that lands a stack needs a pass at every pull request it lands. A verifier that could not finish records incomplete, never a pass. The gate covers every merge it sees, and agents have no override. The human makes a refused merge from his own shell.

## Considered options

- **Verdicts as GitHub commit statuses, made a required check.** Stronger, because it would also stop a merge from GitHub's site or any other client. Not now. It needs admin rights on every target repository and a GitHub App, and it publishes to repositories the human does not administer.
- **Match the text of tool calls.** Rejected. It misses a command built inside a codemode script, `gh api`, `gh stack merge` and `--auto`, and the harness already dropped a shell-text guard on `pi --print` for its false positives. The wrapper sees the arguments `gh` itself receives.
- **A verdict only at the exact head.** Rejected. A stack rebase moves every PR above it to a new SHA without changing its patch, so each would need a new review.
- **Exempt merges between work branches, or docs-only changes.** Rejected. Each exemption brings back a judgment call, and a fresh verdict costs $0.15 to $1.03.
- **Allow auto-merge on a head that has a pass.** Rejected. GitHub completes the merge later, at whatever head is ready, without the local gate.
- **An override for agents.** Rejected. It would put Root B's merges one flag away.

## Consequences

- The gate stops ordinary merges, not a deliberate bypass. The real `gh` by its full path, or another API client, goes around it, and so does a merge through `gh api` whose body comes from a file or stdin.
- `gh stack merge` cannot pin a head, so a push between the check and a stack merge can still land a head with no verdict.
