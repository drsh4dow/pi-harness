---
when: Multi-step work such as sweeps, migrations, or runs of similar edits, and deciding how to order commits or PRs.
---

# Sequence work into verifiable units

Order work as small units that each end in a state you can check, and do not advance until the current one is green.

In a sweep, migration, or run of similar edits, each unit is a bracket: known-good state, one change, run the fastest check that can fail on it, proceed. Run the per-unit check even when a tool does the edits. Run the slow gate, such as the full suite, once per tree you hand off or push. Where a project file demands it before every commit, obey it with one commit for the whole work, and flag that rule as debt with its measured time.

Deliver in the order that proves the work: the failing test first, then the fix. The subtraction before the reshape. The baseline before the treatment. Each commit lands on its own.
