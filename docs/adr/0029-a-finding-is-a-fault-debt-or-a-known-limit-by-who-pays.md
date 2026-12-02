# A finding is a fault, debt or a known limit, sorted by who pays

Agents finishing a task kept finding edge cases, and each fix or ticket made more work, so the task never reached its goal. In the human's words, "tech debt should go to zero, that doesn't mean handling all edge cases", and "edge cases tend to infinity".

So a finding is sorted by who pays for it. A fault is one a user or a stated check pays for. It gets fixed in this change and alone fails a verdict. Debt is paid again at every later change. It is never added, and it is paid when it taxes the change and costs less to pay than to carry. A known limit costs nobody until it occurs. It gets one line, and at most one boundary check when the code answers wrongly for it, since one check costs one line however many cases fall outside the valid set. A finding becomes a fault only when its reporter writes the line that proves it, because a line asks for evidence a reader can check. A pull request gets two repair rounds, and when the second fails its design is decided again before a third fix.

## Considered options

- **A finding that blocks nothing is a known limit, with no fix.** We did this, and dropped it. It defined a known limit by what it is not, so agents filed anything that failed no criterion under it. In prompt cases they left an uncapped retry loop on a network call as a known limit 10 of 10.
- **A rule for the author alone.** We did this, and dropped it. The reviewer still failed the verdict on any edge case, and the merge gate needs a pass, so the author fixed the edge case anyway.
- **A severity scale that blocks above a level.** Rejected. It asks the agent that found a bug to grade it.
- **A run that proves every finding.** Rejected for a review. A reviewer of a design or a UI often has no cheap run.
- **No `Harm` line.** Rejected. An attacker is not a user in good faith, and a crash in the middle of a write is on no user's path, so the bar would pass security and data-loss findings.
- **A handler for each edge case.** Rejected. The cases have no end, and each handler has edge cases of its own.
- **A ticket for every finding or every debt, or a follow-up quota.** Rejected. Each ticket is owned work, so the loop returns, and a quota does not limit tickets nobody started.
- **Pay all debt at once.** Rejected. Paying can cost more than the task, and in another team's repository the debt is theirs to pay.

## Consequences

- A real bug whose path the reviewer cannot write is a known limit until someone writes the path.
- A change can grow by the faults its work finds in the base.
- In a project where the team wants follow-up tickets, agents file none unless asked.
