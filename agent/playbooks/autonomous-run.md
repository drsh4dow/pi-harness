---
description: "keep working until a stated exit condition holds."
---

### Autonomous run

**You own the exit condition. Define done, persist the run contract, and drive to it without stopping.**

1. Record the run contract in `STATE.md` via `select_work` before the first iteration: the goal, the checkable exit predicate such as tests green or all N PRs merged, granted permissions with their scope, and explicit exclusions. On pickup, restart or post-compaction turns, read `STATE.md` first and honor those permissions, exclusions and exit predicate until the user changes or revokes them.
2. Use `watch` to wake on a CI result, merge or ref change. Bound the command with a timeout so you can check progress if the event never arrives. Without an event, watch a timer set to the next useful check. End your turn while waiting.
3. Each iteration makes the smallest change the evidence justifies, verifies it against the predicate, commits if it advanced, discards changes that didn't help. Belt-and-suspenders that "might help" gets reverted, not left to ride.
   Sequence the work via the **sequence-verifiable-units** principle, verifying each unit before the next instead of batching checks at the end.
4. Mid-run discoveries that support the goal are yours within granted permissions and exclusions. Use the same division of work for broken skills, related bugs, flaky verifiers, review noise, tooling failures, orphaned follow-ups and fixable drift. Put out-of-band fixes in their own PR within assigned repos. Keep the predicate as the main drive, and return to it after each side fix.
5. When one track hits a blocker such as an unapproved action, missing access or an open user decision, record it in `STATE.md`, surface it once with concrete unblock steps and keep all independent unblocked work moving.
6. Checkpoint every iteration via the **show-me-your-work** skill, a row for what changed and whether the predicate moved.
7. Stop when the predicate is met or every remaining track is genuinely blocked. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning, and never relax the predicate to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, open blockers if any, final predicate state.
