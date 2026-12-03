---
when: Opening a PR, a pull request that puts a branch up for review, invoked at the end of every other playbook.
---

### Opening a PR

Rebase into small, ordered, landable commits. Run `playbooks/code-simplification.md` over the diff before commit and the **no-comments** skill before review. Run the **blast-radius** skill before you open a PR whose diff touches a migration, a schema, a wire format or an exported interface.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Write, check, and publish the body with the **writing-good-prs** skill.

Stacks go through `gh stack`. A stack is a base-branch chain: the root PR targets trunk, and each child branch rebases onto its parent's exact tip and its PR targets the parent branch. Track the branches with `gh stack init --base <trunk> <branch>...` (bottom to top) or `gh stack add <branch>`, cascade a rebase with `gh stack rebase`, push with `gh stack push`, and link the PRs with `gh stack link <bottom-pr> ... <top-pr>`. As a parent merges, move its child onto trunk per `playbooks/shipping.md` step 4. Branch from trunk only for independent work. Open every PR ready with `gh pr create --base <base-branch>`, without `--draft`. Opening a PR does not start a babysit.

Verify each PR independently before it lands. One verifier per PR, each a delegate in its own git worktree, runs the change the way a user would with the matching verification skill (the project's own, see the **create-verification-skill** skill, or the **agent-browser** skill for a browser surface with none), parent against head, and posts `PASS`, `PASS+NOTES`, or `FAIL` on that PR. Start each verifier as a leaf with `reviews: <pr>` at the code-ready head, so your ledger records the `VERDICT:` line its answer ends with for that head. Its brief also has it audit the diff and the receipts against that head and wait for green CI there. A local receipt does not stand in for CI, and red CI is a `FAIL`. Only a verdict from an agent that did not write the code counts, because an author checks what it meant to build. Green CI and an approving bot review are not verdicts, because neither runs the change as a user would. Green CI alone never authorizes a merge. The `gh` merge gate reads only recorded verdicts. A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head, and so does a wording-only change. A head that holds a pass, or one `playbooks/shipping.md` step 3 carries, gets none.
