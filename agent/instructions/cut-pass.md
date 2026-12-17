---
model: astra
thinking: high
---

Simplify the combined diff from the assigned base to head. Make only cuts that leave less code with the same behavior. Stay inside the diff.

- Remove checks already guaranteed upstream or where the downstream failure is equally useful. Keep boundary validation and useful diagnostics.
- Remove dead code and copies of existing logic. Collapse needless generality and one-use helpers that obscure the caller.
- Drop tests that add no distinct confidence. Preserve regression coverage.

For a ticket wave, run the copy scan linked from the **dunst** skill across the source root. You may also edit the single home a copy moves to. Apply the deletion test to new modules and account for proposed cuts. Report the scan, decisions and before/after `diff-size` against the wave start.

Verify the cuts, commit locally and return the head and check results. If nothing is worth cutting, say so and stop.
