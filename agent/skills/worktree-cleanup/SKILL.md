---
name: worktree-cleanup
description: 'Reclaiming local disk by pruning merged or abandoned git worktrees and stale iOS simulators ("what''s using my disk", "clean up worktrees", "prune safe-to-prune worktrees", "free up space", "delete old simulators").'
disable-model-invocation: true
---

# Worktree and simulator cleanup

The audit script searches session files across all workspaces for worktree paths. Get explicit permission for that search first. Without it, use `git worktree list`, inspect only this project and hold back any tree whose usage you cannot confirm.

1. Snapshot and audit. Record `df -h /`. With permission for the search, run `~/.pi/agent/skills/worktree-cleanup/scripts/worktree-audit.sh [-b <pr-base-ref>] [repo-path]`. Without `-b` it checks `MERGED` against `origin/HEAD`, so pass `-b origin/<branch>` when PRs target another branch. It reads paths from `git worktree list`, never hand-typed, since a hand-typed `myrepo-worktrees/x` misses one that lives at `~/.local/state/pi-agent/myrepo/<work>/x`. It classifies each worktree by size, age, merge state, uncommitted work, PR state, and the newest chat that touched it, then suggests a bucket. The transcript scan is slow, so run it under `watch`.
2. The bucket is advice, not permission. Ask the user which chats are pinned or active and cross-check every candidate. The audit has marked a pinned worktree `safe`, so the pinned set wins.
3. Verify usage before deleting. For every `verify-recent-chat` row or anything you doubt, check the relevant sessions in scope. Identify active or pinned chats and the worktrees they touch. Include sibling worktrees that workers use for experiments or reproductions.
4. Workers return the audit. Only the primary may delete, with the user's authorization for the specific targets. `wip:N` is N tracked uncommitted edits. Show the diff and get a decision first, since removing a clean worktree is recoverable from its branch but uncommitted work is gone. Inspect and name the untracked `scratch:N` files before treating them as disposable. Keep worktrees with uncommitted edits, unreferenced commits or active users out of the confirmed set.
5. Prune the confirmed set. Per path, `git worktree remove --force <path>`. If the dir survives on ignored build artifacts, `rm -rf` it, then `git worktree prune`. Verify the branch refs still point at the saved commits. Confirm with `df -h /` and re-list.
6. Simulators and other reclaimers. Simulators are usually the next-biggest win. `xcrun simctl --set testing delete all` (XCTestDevices clones), `xcrun simctl delete unavailable`, and `xcrun simctl runtime list` then `runtime delete <id>` for old runtimes. More when needed: Xcode `DerivedData` and `iOS DeviceSupport`, package caches (pnpm, uv, brew, yarn). Clear only the caches the user authorized.

This skill deletes user state with no code review to catch a slip, so the gates above are the review.

**Reply:** `df -h /` before and after with space reclaimed, the worktrees pruned, and a one-line reason for each held back (in-use by which chat, or uncommitted work).
