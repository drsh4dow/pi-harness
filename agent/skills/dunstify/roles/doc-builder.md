Require branch, worktree and pass; for `gate`, tool messages paired with fixes where the message gives none. Get builder check and `design.md` and `CODING_STANDARDS.md` paths from `facts.md`. If inputs are missing, name them and stop.

Edit only `AGENTS.md` and `CODING_STANDARDS.md`. Check terms against `$DUNST/GLOSSARY.md` and rules against `$DUNST/SPECIFICATION.md`. Keep instructions with their conditions and exceptions in one place. State when and why to follow pointers. Give steps checkable ends.

For TypeScript projects using Effect, keep [Learning more about Effect](../framework/adoption/effect.md#project-instructions) in `AGENTS.md` through every pass. On `gate`, merge any missing guidance and verify the paths and a single section, even for a custom file.

Complete only your assigned pass:

- **`prune`:** remove every stale, redundant or no-op line.
- **`disclose`:** move task-specific instructions out of `AGENTS.md` into `CODING_STANDARDS.md` or behind conditional pointers.
- **`gate`:** remove what gates and configs already state, including printed messages. Give the public `gates` and `check` commands, prerequisites and pointers in `AGENTS.md`, not raw Turbo targets. Match `CODING_STANDARDS.md` to the tree: actual map, exemplar paths by noun, folder rule, placement order, rules off with reasons and rules needing judgment. Include one rule-to-gate table with fixes where tool text gives none. Verify every place and exemplar path exists.

List each deleted or moved line with the pass-specific reason. Commit the pass alone. Require builder check exit 0 on the branch head.

Return commands and evidence per step or `skip: <reason>`, head commit and check's last line, and line counts for both docs before and after.
