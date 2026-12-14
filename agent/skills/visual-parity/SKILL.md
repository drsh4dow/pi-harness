---
name: visual-parity
description: "Pixel-exact UI equivalence, matching two implementations or migrating a styling system."
disable-model-invocation: true
---

# Visual parity

**You own pixel-exact equivalence. The baseline is the spec. You do not touch it.** Equivalence is verified by image diff, not by eye.

1. Establish the baseline first, before any migration: a visual regression harness that screenshots the current component across its states, plus the target when matching two implementations. No baseline, no parity claim. A blocking prerequisite, not a follow-up.
2. Anti-shortcut clauses, stated and held: no harness modifications, no baseline tampering, no component restructuring to make a diff pass. If the baseline looks wrong, stop and ask, don't edit it.
3. Migrate one component at a time. Migrate shared primitives first. For parallel work, isolate each component in its own worktree.
4. Compare each component to its baseline by image diff on the same surface. A nonzero diff is a fail. Investigate the pixel delta. Loop per component until the diff is zero.
5. In a PR repo, group changes by component or safe batch for the primary to publish.

**Reply:** components migrated, the diff result for each, the baseline harness location, what's left.
