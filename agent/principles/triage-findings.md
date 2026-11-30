---
when: Reviewing or verifying a change, holding a finding someone reported, or about to handle an edge case no acceptance criterion names.
---

# Triage Findings

A program always has more edge cases than anyone will handle, and each fix adds code with edge cases of its own. Handle the cases a user reaches.

## A finding counts when it carries its line

A finding counts when you can write one of these lines beside it:

- **Fails.** The acceptance criterion, gate, or doc line it fails.
- **Path.** Who the user is, what they do through the real entry point (a command, a click, an API call), and what they then see or lose. The user acts in good faith and uses the product for its purpose. Ordinary mistakes count, and contrived input does not. An ordinary failure of the outside world, such as a network or a dependency, is on a user's path.
- **Harm.** What cannot be undone once it happens: stored data lost or corrupted, a secret or access leaked, money moved. Name the events that cause it in the code as it stands. Harm counts however rare it is.

A finding that counts is a **fault**. A missing test counts when the behavior it would guard counts. Any other finding is **debt** or a **known limit**.

Write the line before you report a finding, and before you add a guard or a branch for a case. Whoever reports a finding writes its line, so a finding that reaches you without one is no fault until someone writes it.

## What a finding gets

- **A fault** gets a fix in this change. Only it fails a verdict or holds work up.
- **Debt** is a cost paid again at every change or every run while the behavior is right, such as a workaround, a duplicate, a layer that only forwards, or a slow check. Never add it. Pay it now when it taxes this change and paying costs less than carrying it through the task. Otherwise flag it once where a known limit's line goes, with what it costs and the question of what it buys. In a repository you do not own, flag it and leave it.
- **A known limit** is a case off every real path, which nobody pays for until it occurs. It gets one line, in the review and in the PR, and no handler of its own. When the code answers wrongly for it, reject it per step 2 below. It gets no ticket unless it breaks the spec or the human asks for one.
- **A cut** is debt paid by deletion: a finding whose fix removes more production code than it adds and keeps behavior, such as a copy of logic that lives elsewhere, a module that fails the deletion test, or code nothing reads. A cut is never a known limit, never holds a slice up, and gets no ticket. A reviewer lists each cut in its verdict, and the root hands it to the next **cut pass**, which applies it. Work of fewer than three slices hands its cuts to the simplification pass that `playbooks/feature.md` runs over the whole diff before the PR.

## Fix by removing the case

When a finding needs a fix, take the first that works:

1. Remove the path, so the case cannot occur.
2. Reject the input at the boundary, in one check that states the valid set and rejects the rest, so no case answers wrongly and the cost is one line however many cases there are.
3. Handle the case. A known limit never gets here.

A fix adds only what its finding needs.
