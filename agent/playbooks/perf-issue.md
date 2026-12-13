---
when: Slowness to measure and fix against a baseline, like a slow query or test suite ("taking so long", "takes ages").
---

### Perf issue

**You own the measurement story. Plan, review, verify the numbers.** Tie every fix to a measurement, don't read source instead of measuring.

1. Capture a baseline trace via the matching verification skill. Vet the baseline, and each later number, with the **benchmark-checklist** skill.
2. Trace the code to ground hypotheses. Don't claim a perf ceiling without running it first.
   Try the performance mantras in order, cheapest first:
   1. Don't do it. Stop work whose result nothing uses rather than cheapening it.
   2. Do it, but don't do it again.
   3. Do it less.
   4. Do it later.
   5. Do it when they're not looking.
   6. Do it concurrently.
   7. Do it cheaper.

   When an earlier mantra meets the target, stop.

3. Hand the profiling and the fix to one leaf on `lead`, briefed with your baseline and step 2's hypotheses. It edits the hot path itself and shows the profile, benchmark, and output before and after. A one-way-door shape, such as a new storage format, goes to `architect`, then to a `lead` dispute with `~/.pi/agent/instructions/dispute.md`. Hand the shape's implementation, any new regression test, and independent verification to `code`. Review the diff per `playbooks/code-review-and-quality.md`. When `lead` edits after `code` on one PR, follow that playbook's phase-gated review. Capture a post-fix trace.
   Apply **principle-sequence-verifiable-units**, verifying each attempt before trying the next.
4. Parse and compare the artifacts (JSON to sqlite, diff). "Inconclusive" or wrong-surface is not a pass. Flag it.
5. Cite the measurement in the PR.
6. Run **Opening a PR**.

For sustained improvement against a metric rather than a one-off fix, use the Hillclimb playbook (`playbooks/hillclimb.md`).

**Reply:** baseline number, post-fix number, delta, artifact path.
