---
status: proposed
---

# A finding is a fault, debt or a known limit, sorted by who pays

Amends ADR 0011 and ADR 0022.

ADR 0011 and ADR 0022 sorted a finding into one that counts and a known limit, and defined the known limit by what it is not. So agents filed anything that failed no criterion under it. In prompt cases, agents left an uncapped retry loop on a network call in a file they had edited as a known limit 10 of 10, and left a parser's wrong answers for three inputs no criterion names as known limits 5 of 5. The other way round, when every finding became a fix or a ticket, work ran for hours on edge cases, which is what ADR 0011 stopped. In the human's words, "tech debt should go to zero, that doesn't mean handling all edge cases", and "edge cases tend to infinity".

So a finding is a fault, debt or a known limit, as `GLOSSARY.md` defines them, and the triage-findings principle holds the rules:

- An ordinary failure of the outside world, such as a network or a dependency, is on a user's path, so the `Path` line of ADR 0022 covers it.
- A fault gets a fix in this change, a fault the base already has included. Only a fault fails a verdict.
- Debt is never added. It is paid in this change when it taxes the change and paying costs less than carrying it through the task. Otherwise it is flagged once, where a known limit's line goes, with what it costs and the question of what it buys. In a repository the human does not own, it is flagged and left. A cut is debt paid by deletion and keeps the route ADR 0019 gave it.
- A known limit gets one line and no handler of its own. When the code answers wrongly for it, the fix is the one check that states the valid set and rejects the rest. This replaces "no fix" in the first rule of ADR 0011, and it is the second step of the fix order in ADR 0022, with the third step closed to a known limit.

`tools/cases/cases/findings.ts` holds the prompt cases.

## Considered options

- **Two kinds, with only a wider `Path`.** Rejected. It moves the retry loop to a fault, but debt that behaves right has no line to write, so it stays a known limit or blocks as a fault.
- **A handler for each edge case.** Rejected. The cases have no end, and each handler has edge cases of its own. One check costs one line however many cases fall outside the valid set.
- **A ticket for each debt.** Rejected for the reason ADR 0011 gives: each ticket is owned work, and the loop returns.
- **Pay all debt at once.** Rejected. Paying can cost more than the task, and in another team's repository the debt is theirs to pay.

## Consequences

- A drive's bug that the base has too is fixed in the change when it is a fault, so a change can grow by the faults its drive finds.
- The code reviewer lists debt under its own heading, and debt never fails a verdict.
- The writing-good-prs skill names only known limits in a pull request's Scope, so a debt flag rides there on the principle alone.
