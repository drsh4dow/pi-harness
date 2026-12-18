---
description: "keep working until a stated exit condition holds."
---

### Autonomous run

**You own the exit condition. Define done, then drive to it without stopping.**

1. State the exit condition as a checkable predicate before the first iteration (tests green, repro fixed, all N PRs merged, pixel-diff zero).
2. Use `watch` to wake on a CI result, merge or ref change. Bound the command with a timeout so you can check progress if the event never arrives. Without an event, watch a timer set to the next useful check. End your turn while waiting.
3. Each iteration makes the smallest change the evidence justifies, verifies it against the predicate, commits if it advanced, discards changes that didn't help. Belt-and-suspenders that "might help" gets reverted, not left to ride.
   Sequence the work via the **sequence-verifiable-units** principle, verifying each unit before the next instead of batching checks at the end.
4. Mid-run discoveries that support the goal are yours. Use the same division of work for broken skills, related bugs, flaky verifiers, review noise, tooling failures, orphaned follow-ups and fixable drift. Put out-of-band fixes in their own PR. Handle reversible work yourself. Surface only irreversible actions, genuine product or preference calls no experiment can settle, or a real dead end. Keep the predicate as the main drive, and return to it after each side fix.
5. Checkpoint every iteration via the **show-me-your-work** skill, a row for what changed and whether the predicate moved.
6. Stop when the predicate is met. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning, and never relax the predicate to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, final predicate state.
