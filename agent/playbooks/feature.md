---
when: New or changed behavior, such as to add or change a feature, option, command, or setting, or implement a ticket.
---

### Feature

**You own the design. Plan, review, verify.** Delegate implementation. Stay in the lead.

1. Name the acceptance criteria you build to, from the ticket, the spec, `STATE.md`, or the task message. When you cannot write them without guessing a product call, a root runs `playbooks/align.md` first, and a delegate stops and reports what is missing.
2. Trace the affected subsystem.
3. When your brief names no sketch, run `architect` for a one-way-door shape (a schema, a wire format, or an interface another slice builds on) or when your task asks for it. Settle any other shape as you build. Run `interrogate` before building on a design with a claim a run can prove, such as a state model or a retry.
4. Write the throughput checkpoint as four items under `### task` in your `## Steps`. A dimension that genuinely does not apply (single file, no fan-out) keeps its item with `n/a: <reason>` rather than being dropped:
   - **Blocking first steps.** Gates run before fan-out.
   - **Independent workstreams.** Disjoint files, services, or layers parallelize. Shared writes serialize.
   - **Shared mutable state.** Default to splitting the target (**principle-separate-before-serializing-shared-state**). Serialize only for real invariants.
   - **Smallest safe decomposition.** If one worker is best, name why.
5. Before you hand an owner a brief that carries a design sketch it builds from, have a leaf on `lead` with `instructionsFile: ~/.pi/agent/instructions/dispute.md` dispute it once. Apply what you accept, and record the resolution under `## Dispute resolution` in the sketch alongside `## Synthesis decision`.
6. Hand code-writing to a delegate with the named data shape and its organizing structure per **principle-model-the-domain** (a state machine over scattered booleans, a table/registry over branching, a typed model over repeated shape assumptions), chosen before the delegate writes logic, and the acceptance criteria. Pick its model alias from the `delegate` tool's `model` parameter. A scoped rename goes to `mechanical`. A rename of a key another program reads is a contract call even at one line, and so is a match a `mechanical` leaf returns. Settle it yourself, then hand the edit to `code`. Hand each change to one leaf. When a multi-file change admits several valid shapes (error handling, abstraction layer, test structure), start a fresh read-only leaf with `instructionsFile: ~/.pi/agent/instructions/code-reviewer.md` on its diff once it commits and its checks pass, with the model, brief, and review order `playbooks/code-review-and-quality.md` names. A small, obvious change gets no reviewer unless your task requires one. Run the **arena** skill when the task asks for one, or when a fork that is costly to reverse has alternatives no cheap prototype or benchmark separates. **principle-laziness-protocol** skips neither a required reviewer nor a required arena. A leaf, which cannot start delegates, owns the diff directly. No "standing by" reply that waits on a nested agent. Surgical edits, re-ground against the source for upstream-derived files. Port shared-primitive improvements to all consumers and verify each. Commit liberally. The step is done when each delegate's work is committed on your branch.
7. Verify on the matching surface. "Inconclusive" or wrong-surface is not a pass. Flag it.
8. Before a `lead` leaf edits a diff that `code` wrote, follow the phase-gated review order in `playbooks/code-review-and-quality.md`. Hand one pass of `playbooks/code-simplification.md` over the whole diff to a leaf on `lead` to delete what no acceptance criterion needs, and commit it. Then rebase into small, ordered commits.
   Use **principle-sequence-verifiable-units**, building, verifying, and committing each small unit before the next.
9. Run **Opening a PR**.

A root hands a lone scoped edit straight to a leaf, even with written acceptance criteria. It hands larger code-coupled work (one feature, one migration) to a single owner with the checkpoint inline, and that owner fans out to leaves after the blocking phase. Parent-level fan-out is for slices that produce independent artifacts (audits, cross-subsystem investigations, competing experiments). Rewrite the checkpoint at phase boundaries. Spawn a fresh delegate rather than chaining interrupts. An owner's fresh delegate is a leaf.

**Reply:** what you built, what you chose and why, the throughput checkpoint, open decisions. Tables for design alternatives.
