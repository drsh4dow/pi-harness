---
when: Opening a PR, a pull request that puts a branch up for review, invoked at the end of every other playbook.
---

### Opening a PR

Rebase into small, ordered, landable commits. Run `playbooks/code-simplification.md` over the diff before commit and the **no-comments** skill before review. Run the **blast-radius** skill before you open a PR whose diff touches a migration, a schema, a wire format or an exported interface.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Write, check, and publish the body with the **writing-good-prs** skill.

Stacks go through `gh stack`. A stack is a base-branch chain: the root PR targets trunk, and each child branch rebases onto its parent's exact tip and its PR targets the parent branch. Track the branches with `gh stack init --base <trunk> <branch>...` (bottom to top) or `gh stack add <branch>`, cascade a rebase with `gh stack rebase`, push with `gh stack push`, and link the PRs with `gh stack link <bottom-pr> ... <top-pr>`. As a parent merges, move its child onto trunk per `playbooks/shipping.md` step 4. Branch from trunk only for independent work. Open every PR ready with `gh pr create --base <base-branch>`, without `--draft`. Opening a PR does not start a babysit.

Each PR gets one independent verification, at its code-ready head. Start one verifier, a leaf that did not write the code, in its own git worktree, with `reviews: <pr>`, so your ledger records the `VERDICT:` line its answer ends with for that head. Its brief has it run the change the way a user would, parent against head, with the matching verification skill (the project's own, see the **create-verification-skill** skill, or the **agent-browser** skill for a browser surface with none), audit the diff and the receipts against that head, and post `PASS`, `PASS+NOTES`, or `FAIL` on the PR. Only a verdict from an agent that did not write the code counts, because an author checks what it meant to build. Green CI and an approving bot review are not verdicts, because neither runs the change as a user would. The `gh` merge gate reads only recorded verdicts. A PR that holds a pass at its head, or one `playbooks/shipping.md` step 3 carries, gets no new verifier. Any other new head, from a rebase or a minor fix, gets one new verifier there.
