---
when: Reviewing a diff, pull request, or change before it merges, whoever wrote it, even when pasted inline.
---

# Code review and quality

A review decides whether a change is ready to merge and what its author fixes first. Approve a change that leaves the code healthier and meets its criteria, even when you would have written it another way. To review in several lanes at once, use the **swarm** skill.

## Delegating a review

Start a delegated reviewer as a fresh leaf with `instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"`, whose profile runs on `lead`. Reviewers run on `lead` or `code`, never `architect`. When the `delegate` tool's `model` parameter picks another alias for the diff's editors, pass that alias as `model`. Read the editors from your delegation record or the owner's answer, not from the git author or the account. Give the reviewer the diff, the criteria, and the checks, not the author's verdict.

When `code` and `lead` both edit one PR, gate the review in two phases.

1. **Phase 1.** Start a fresh `lead` reviewer on `code`'s diff without `reviews: <pr>`, so it does not record a verifier verdict. Ask for a verdict in the task message. When a second phase-1 review of one PR returns `FAIL`, run the **interrogate** skill. After that diff passes, have a `lead` leaf run the simplification or copy edit.
2. **Phase 2.** Start a fresh `code` reviewer with `reviews: <pr>` on `lead`'s diff to verify that behavior matches the SHA phase 1 reviewed.

A later implementation edit reopens phase 1 with a fresh `lead` reviewer on the new diff. Split a mixed PR whose `code` diff was not reviewed before `lead` edited, and review each PR on its own. Keep a wave cut PR `lead`-only and review it on `code`.

Stop the review loop on `PASS+NOTES`. Send its notes to the next scheduled cut pass or `playbooks/code-simplification.md` pass on `lead`, never to another repair round. When no pass remains before handoff, list the notes in the PR body and stop.

## Steps

1. **Read the intent.** Read the task, spec, or PR body and its acceptance criteria before the code, since a `Fails:` line needs a criterion to cite.
2. **Read the tests first.** Each behavior on a user's path needs a test that checks behavior, per **principle-test-behavior-not-implementation**. Prove a test catches a regression by experiment. In a disposable copy of the checkout, never the checkout under review, invert one condition the change adds and run the suite. A mutation that stays green is a missing test, so name the case.
3. **Read the implementation on five axes.**
   - Correctness. It meets the spec, and handles each input and error path a user reaches through the real entry point, with no race or state drift.
   - Readability. Hold it to **principle-engineering-standards** and **principle-minimize-reader-load**.
   - Architecture. It follows the existing patterns or justifies a new one, keeps feature logic in the module that owns it, and reuses the canonical helper. A refactor must remove branches, modes, or layers, so count the concepts a reader holds before and after, and treat an unchanged count as relocation. A conditional bolted onto an unrelated flow is a missing model. A change that grows an already large file decomposes it first.
   - Security. Outside input is validated at the boundary, secrets stay out of code and logs, auth is checked, queries are parameterized, and output is encoded. Depth lives in `playbooks/security-and-hardening.md`.
   - Performance. No N+1 query, unbounded loop or fetch, or list endpoint without pagination. Depth lives in `~/.pi/agent/references/performance-checklist.md`.
   - Dependencies. A new one earns its place only when the stack cannot do the job. An upgrade moves one package per change, with its changelog read and its lockfile diff reviewed.
4. **Check each finding before you report it.** Trace the callers, guards, and tests that reach the changed code, and drop a finding they rule out. Label a defect the base already has apart from one this change adds. Zero findings is a valid result.
5. **Sort each finding** per **principle-triage-findings**.
   - A fault carries its `Fails:`, `Path:`, or `Harm:` line and a specific fix. Only a fault blocks the merge.
   - Debt gets one line with what it costs and what it buys. Flag it, and let it merge.
   - A known limit gets one line and no fix.
   - A cut names what to remove and where its logic already lives. A cut pass (`~/.pi/agent/instructions/cut-pass.md`) or the next `playbooks/code-simplification.md` pass applies it.
6. **Name the remedy, not only the problem.** Propose the move: a typed model or a dispatcher for a chain of conditionals, one flow for duplicate branches, feature logic moved to its owner, the canonical helper for a near-duplicate, an explicit type boundary that removes downstream branches, or deletion of a wrapper that only forwards. Prefer the remedy that removes moving parts over one that spreads them.
7. **Check the verification story.** Find what ran, whether the build passed, and whether anyone drove the change on its real surface, with a before and after for a UI change. A claim nobody ran is no evidence.
8. **Report by leverage.** Faults come first, then structural problems, then the rest. One structural problem outweighs ten small notes. State a fault as a fault, with its measured cost when you have one. Settle a disagreement with data first, then the project's style guide, then the principles. When the author holds context you lack and disputes a finding that is not a fault, defer.
