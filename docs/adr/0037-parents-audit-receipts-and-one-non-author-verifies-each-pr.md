# Parents audit receipts, and each pull request gets one verification by a non-author

This amends ADR 0034, whose orchestrator "judges each answer against the real artifact" and hands "any run of a build, test, check, scenario, measurement or review" to a leaf. Playbooks said "verify" at every level, so a parent read its child's pass as a step still to do and started a leaf to do it again. In two dunify runs a root started a second verification by a non-author of a tree that a non-author leaf under its owner had already passed, and the owner had said so in its answer. In s2-s4 that leaf lived 431 s around a 3.3 s `bun run check`, and in full-s0 it lived 225 s (`~/.local/state/pi-agent/pi-harness/dune-research/receipts/baseline.md`). Each leaf worked in a fresh clone, which has its own receipt key, so the receipt cache did not replay the pass.

The human adopted the model of pstack's poteto-mode (`cursor/plugins` at `ee0b0d82`, `pstack/skills/poteto-mode`), in his words "this should be adjusted on the main harness so it follows this approach instead of making the parent verify", and asked that her words stay verbatim. Prompts quote her sentences as written, with "delegate" for "subagent" and "brief" for "kickoff", the words this harness uses. So:

- The owner and leaf roles carry `worker.md`'s "The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it."
- A parent reads the diff and audits the evidence. It accepts a check when the answer quotes the check tool's receipt line verbatim and the line names the head's tree, whoever ran it. Otherwise a leaf runs the check. A report with no receipt line or artifact path is not evidence. The rule sits once, in the `delegate` tool's guidelines, so roots and owners both get it.
- The same guidelines carry `SKILL.md`'s rule for fix rounds: "Give a fix round, a follow-up, a retry, or the next queue item to a fresh subagent with the original brief, every later directive, and the prior agent's report and branch. Resume an existing subagent only when the work needs state that lives in it and is costly to move: its checkout, its uncommitted changes, or a process it still runs."
- Each pull request gets one verification by a leaf that did not write the code, started with `reviews: <pr>` at the code-ready head, so the merge gate's ledger records its verdict. It also waits for green CI at that head, because a local receipt does not stand in for CI. PR 292's local receipt passed on a tree whose CI run failed under `GITHUB_ACTIONS`. A parent that finds a pass at the head, or one that carries by `git patch-id --verbatim` per ADR 0009, starts no new verifier. `playbooks/opening-a-pr.md` holds the rule and `playbooks/shipping.md` step 3 holds the carry.

A receipt stands in for a run because the check tool signs it (ADR 0036), though a model that reads `receipts.key` in its own shell can still forge one.

## Where this differs from pstack

pstack's `autopilot-full.md` says "A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head, and a wording-only change gets none." Here a wording-only change gets a single verifier too. In this harness prompt text is code: a changed sentence in a role, a playbook or a guideline changes what agents do, and only a run shows how.

## Considered options

- **Every parent verifies again, as before.** Rejected. It costs a leaf per level, 225 s and 431 s in the runs above, for evidence that already existed.
- **Accept only a receipt that a non-author ran.** We did this, and dropped it. The check tool runs the command and signs the receipt (ADR 0036), so who started it cannot change the exit code. In headless runs the rule added a `--fresh` round in 2 of 3 runs, each an owner rejecting the writer's cached receipt (`~/.local/state/pi-agent/pi-harness/dune-research/receipts/runs.md`).
- **Keep the receipt rule in `agent/roles/owner.md` alone.** Rejected. Both extra verifications above were started by roots, which had no such rule.

## Consequences

- A parent's audit costs a diff read and one `git rev-parse <head>^{tree}`, not a leaf.
- An author still picks what to check. The verifier at the code-ready head is the one non-author judgment of what to test, how to drive the change and what the diff does.
- A quoted receipt line is the delegate's text. A parent that doubts one has a leaf run the same command, and `check --fresh` stays the only proof that does not trust the model's shell.
