---
when: Before a commit, or to simplify, clean up, deslop, or reduce the complexity of working code, even pasted inline.
---

# Code simplification

A simplification changes how code reads and keeps what it does. An orchestrator hands simplification and cuts to a leaf on `lead`, and hands any new behavior test or independent verification to `code`. When `lead` simplifies after `code` on one PR, follow `playbooks/code-review-and-quality.md` for the phase-gated review.

## Steps

1. **Understand before touching.** For each piece you would change or remove, find why it exists first (Chesterton's fence): its callers, its tests, and `git blame` on its lines. Leave what you cannot explain, and name it in your answer.
2. **Scope to the diff.** Simplify the code this change touched, and apply the cuts its reviewers listed. A `PASS+NOTES` verdict stops the review loop. Hand its notes to the next scheduled cut pass or simplification pass on `lead`, never to another repair round. When no pass remains before handoff, list the notes in the PR body and stop. Leave code outside the diff unless the task names it.
3. **Delete first.** Remove dead code, unused exports, branches no caller reaches, and layers that only forward, per **principle-minimize-reader-load**. Then reshape what is left. Between two forms of equal size, readability decides, and **principle-engineering-standards** owns the rules for nesting, names, helpers, and ternaries. Fewer lines come from removing logic, never from packing the same logic denser. Extract shared code only when the helper's name and contract let a caller read it without opening it, never by a count of repeated lines. When the edit is more than a couple of obvious changes, write the codemod or script that makes it, per **principle-build-the-lever**.
4. **Preserve behavior.** Outputs, errors, side effects, and their order stay the same for every input. Pin them with the existing tests before the first edit. A test changes only when it pinned an implementation detail, per **principle-test-behavior-not-implementation**. A test that fails for any other reason means the edit changed behavior, so undo the edit.
5. **Commit refactors apart.** A simplification goes in its own `refactor` commit, never in a feature or fix commit.
6. **Verify.** Run the tests and the linter on the result, then read the diff. Keep a simplification only when the result is easier to read than what it replaced, and revert it otherwise.
