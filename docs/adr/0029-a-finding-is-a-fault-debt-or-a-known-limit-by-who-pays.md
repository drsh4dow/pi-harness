# A finding is a fault, debt or a known limit, sorted by who pays

Agents finishing a task kept finding edge cases, and each fix or ticket made more work, so the task never reached its goal. When every finding became a fix or a ticket, work ran for hours on edge cases. In the human's words, "tech debt should go to zero, that doesn't mean handling all edge cases", and "edge cases tend to infinity".

So a finding is a fault, debt or a known limit, as `GLOSSARY.md` defines them, and the triage-findings principle holds the rules:

- A finding is a fault when its reporter writes one of three lines beside it. `Fails` names the acceptance criterion, gate or doc line it fails. `Path` names the user, what they do through the real entry point, and what they then see or lose; an ordinary failure of the outside world, such as a network or a dependency, is on a user's path. `Harm` names what cannot be undone, such as lost data, a leaked secret or moved money, and it counts however rare it is.
- A fault gets a fix in this change, a fault the base already has included. Only a fault fails a verdict. The reviewer's template carries the line under each fault, and gives cuts, debt and known limits their own headings.
- Debt is never added. It is paid in this change when it taxes the change and paying costs less than carrying it through the task. Otherwise it is flagged once, where a known limit's line goes, with what it costs and the question of what it buys. In a repository the human does not own, it is flagged and left. A cut is debt paid by deletion, and ADR 0019 routes it.
- A known limit gets one line and no handler of its own. When the code answers wrongly for it, the fix is the one check that states the valid set and rejects the rest. It gets no ticket unless it breaks the spec or the human asks.
- A fix removes the path first, rejects the input at the boundary second, and handles the case last. A known limit never reaches the third step.
- After its full review, a pull request gets two repair rounds, and each adds only what its blocking findings need. When the second fails, the pull request is reported blocked with what still fails, and its design is decided again before a third fix.
- A ticket names its non-goals, and its checks and non-goals stay as written once work starts.

`tools/cases/cases/findings.ts` holds the prompt cases.

## Considered options

- **A finding that blocks nothing is a known limit, with no fix.** We did this, and dropped it. It defined a known limit by what it is not, so agents filed anything that failed no criterion under it. In prompt cases they left an uncapped retry loop on a network call as a known limit 10 of 10, and a parser's wrong answers for three inputs no criterion names 5 of 5.
- **A rule for the author alone.** We did this, and dropped it. The reviewer's instructions still asked whether edge cases were handled and failed the verdict on any Required finding, and the merge gate needs a pass, so the author fixed the edge case anyway.
- **A severity scale that blocks above a level.** Rejected. It asks the agent that found a bug to grade it. A line asks for evidence a reader can check.
- **A run that proves every finding,** as the interrogate skill asks. Rejected for a review. A reviewer of a design or a UI often has no cheap run.
- **No `Harm` line.** Rejected. An attacker is not a user in good faith, and a crash in the middle of a write is on no user's path, so the bar would pass security and data-loss findings.
- **A handler for each edge case.** Rejected. The cases have no end, and each handler has edge cases of its own. One check costs one line however many cases fall outside the valid set.
- **A ticket for every finding or every debt, or a follow-up quota.** Rejected. Each ticket is owned work, so the loop returns, and a quota does not limit tickets nobody started.
- **Pay all debt at once.** Rejected. Paying can cost more than the task, and in another team's repository the debt is theirs to pay.

## Consequences

- A real bug whose path the reviewer cannot write is a known limit until someone writes the path.
- A missing test counts only when the behavior it would guard counts.
- A change can grow by the faults its drive finds in the base.
- In a project where the team wants follow-up tickets, agents file none unless asked.
- The writing-good-prs skill names only known limits in a pull request's Scope, so a debt flag rides there on the principle alone.
