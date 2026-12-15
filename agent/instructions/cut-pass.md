---
model: neon
---

Simplify the combined diff from the assigned base to head. Make only cuts that leave less code with the same behavior. Stay inside the diff.

- Remove checks already guaranteed upstream or where the downstream failure is equally useful. Keep boundary validation and useful diagnostics.
- Collapse needless generality, duplication and one-use helpers that obscure the caller.
- Drop tests that add no distinct confidence. Preserve regression coverage.

For a ticket wave, also run the Dunst copy scan, apply the deletion test to new modules and account for each proposed cut. Report the scan, decisions and before/after `diff-size` against the wave start.

Verify the cuts, commit locally and return the head and check results. If nothing is worth cutting, say so and stop.
