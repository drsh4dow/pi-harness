# Maintain

Restore the project's agreed rules. Take upstream changes only when requested. If you find no prior adoption, offer [Migrate](migrate.md) and stop. Never use `kit.ts` to update a project.

## 1. Establish the starting point

Record the requested scope, project commit, paths and check commands from the repo and CI in `facts.md`. Check that commit in a clean, isolated worktree; flag uncommitted work outside the comparison. Run the project's full check before edits. If it is missing, recover the last accepted command from history and report the gap. Separate failures in scope from unrelated blockers.

Find the last accepted design in project history, `CODING_STANDARDS.md`, gate configs, fixtures and exceptions. Trace any Dunst pin to the adoption or last port **for each affected part**. A skill lock identifies an installation, not what the app adopted. `framework/VERSION` is a bundle content hash, not a Git SHA.

- **Drift:** compare against the project's accepted design, even if the installed bundle is newer.
- **Update:** record the old and target sources in `facts.md`: trusted local path and reviewed commit or bundle hash. Read them in place. If the requested target is unavailable, ask for it and pause the update. The installed bundle counts only if chosen.
- **Unknown base:** show current differences as unattributed. Ask for missing evidence or an explicit decision on each proposed reconciliation. Repair independently proven drift; leave unresolved files and pins alone.

## 2. Compare and get approval

Trace each in-scope rule from guidance and exemplars to actual paths, owners, imports, discovery and enforcement. Check what gates really scan, their negative fixtures, baseline counts and exception expiries. A green check alone can miss a disconnected gate. For Turbo, compare the [workspace coverage](framework/adoption/turbo.md#prove-coverage), native commands and CI entrypoints. Treat adopting Turbo in a native-only repo as an upstream change, not drift.

For known bases, compare the old version with both the target and the project. Include additions and removals. Map kit files to their adapted destinations (e.g. `scripts/markdown.sh` may live at `tools/markdown.sh`). For TypeScript updates involving Effect, compare the [project instructions](framework/adoption/effect.md#project-instructions) with the project's `AGENTS.md`, even if customized. Keep intentional local choices. Propose only applicable upstream changes not already present. Where edits overlap, show the conflict and recommend a resolution.

Report evidence by path, checks run and any gaps. If alignment is verified, report **no changes** and stop without edits, commits or pin changes. Otherwise present the smallest repairs, ports, deferrals and any pin changes together. Wait for approval by scope, including explicit decisions on conflicts, exceptions and changed behavior. Record approved items and the builder check (affected gates and tests) in `facts.md`.

## 3. Repair and verify

Before edits, cover affected stored, sent and printed values with interface tests or [behavior pins](framework/adoption/pins.md). Review scenarios before execution. Compare existing pins; record new ones against the untouched commit in private state and immediately compare. Stop on unexplained differences.

Start one [maintenance builder](roles/maintenance-builder.md) from the recorded commit with just the approved items. Verify the diff against the approvals before folding. Require the project's full check to pass on the combined tip, compare pins again and repeat the affected drift checks. Report remaining failures or decisions. Never refresh expected output to hide a change.

Report the branch, commits, sources, preserved customizations, deferred items and before/after evidence. To roll back, revert only the maintenance commits newest first, restore any separately changed skill installation from its prior lock and rerun the project check and behavior comparisons.
