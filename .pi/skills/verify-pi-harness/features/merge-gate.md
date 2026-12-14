# Merge gate

The `gh` wrapper in `agent/bin/gh` enforces the merge gate and primary-only publishing. For a primary root, native or ACP, a pull request merge requires an explicit merge method (`--merge`, `--squash`, or `--rebase`), a ready pull request (`OPEN`, checks `pass` or `none`, and `APPROVED` or no required review), and one-shot human confirmation in the primary's active TUI over its control socket (`PI_OWNED_WORK_SOCK`), where the human types the exact pull request number. After confirmation, the gate re-reads the pull request to confirm that its URL, base, head, and readiness did not change, then runs the real `gh pr merge` once on the canonical PR URL with `--match-head-commit <head>`. Recorded verdicts are advisory review records for Shipping and neither authorize nor block a merge. In a standalone outside human shell, the wrapper merges a ready pull request in one read on its canonical PR URL with `--match-head-commit <head>`. For every caller, it refuses `--admin`, `--auto`, `--disable-auto` with a merge method, `gh stack merge`, `gh api` merge or auto-merge calls, and `gh api` GraphQL file or stdin reads (`--input`, or `-F` and `--field` with `=@`). For a delegate, a watch, a serve, or any partial owned-work identity, it refuses every external publishing call (`gh pr create`, `gh pr new`, `gh pr merge`, publishing `gh stack` commands, and `gh api` writes to PRs or refs). Each refusal prints its reason to stderr and exits 1. Other allowed `gh` calls reach the real `gh` unchanged.

## Sub-features

- `gate-confirm` prompts the human in an active primary root TUI, native or ACP, with the merge method, PR URL, base, and head SHA, and allows one canonical, head-pinned merge only when the human enters the exact PR number and the second PR read matches.
- `gate-refuse` refuses a primary merge when the human enters anything other than the exact PR number, cancels, or closes the session. It also refuses a primary merge when the call comes from an idle `!` command, print mode, RPC mode, or a missing socket, when the call omits the merge method, or when the PR URL, base, head, or readiness changes between reads.
- `gate-ready` refuses closed PRs, pending or failing checks, GitHub changes requested, and missing required approvals, while allowing ready PRs with no configured checks or required reviews regardless of recorded verdicts.
- `gate-standalone` lets a standalone outside human shell merge a ready PR in one read on its canonical PR URL with `--match-head-commit <head>`, while keeping all prohibited forms blocked.
- `gate-prohibited` refuses `--admin`, `--auto`, `--disable-auto` with a merge method, `gh stack merge`, and `gh api` merge or auto-merge calls.
- `gate-worker` refuses external publishing `gh` calls from a delegate, a watch, a serve, or a partial owned-work environment.
- `gate-through` passes reads such as `gh pr view`, `gh issue list`, and inline `gh api` GraphQL queries to the real `gh` unchanged, while refusing `gh api` GraphQL `--input` and `-F` or `--field` values using `=@` for all roles.

## How to get to it (user POV)

- A primary root, native or ACP, runs `gh pr merge <pr> --squash` (or `--merge` or `--rebase`) with `agent/bin` first on PATH. When the PR is ready, pi opens a permission input dialog in its terminal with the repo, PR number, URL, base, and head SHA, and accepts only the exact PR number for that single merge.
- A human in a standalone shell outside pi runs `gh pr merge <pr> --squash` with `agent/bin` on PATH to merge a ready PR in one read with `--match-head-commit`.
- Any agent runs `gh pr create`, `gh stack`, `gh api`, or `gh pr view` through `agent/bin/gh`.

## Driving it with the driver

Preconditions:

- `bun install` ran in the worktree.
- These proofs need no live GitHub remote, `gh` login, or live model call. Every proof uses fake `git`, `gh`, and `agy` clients and a scripted model.
- For driver scenarios, create a private `TMPDIR` of at most 15 characters with `run_tmp=$(mktemp -d /var/tmp/pXXXX) && chmod 700 "$run_tmp"`. A fresh folder under `/var/tmp` avoids `/tmp` quota limits, `chmod 700` enforces owner-only permissions, and the short path keeps Unix sockets within Linux's 107-byte `AF_UNIX` limit. Remove `"$run_tmp"` with `rm -rf "$run_tmp"` after you finish inspecting its evidence.

- **Wrapper and CLI unit drive.** Run `bun test agent/bin/cmd/gh.test.ts agent/bin/cmd/merge-gate.test.ts`. It exercises `agent/bin/gh` and `agent/bin/cmd/merge-gate.ts` with a fake `gh` and a local control socket, verifying `gate-confirm`, `gate-refuse`, `gate-standalone`, `gate-prohibited`, `gate-worker`, and `gate-through`.
- **Primary-only authority drive.** Run `TMPDIR="$run_tmp" bun src/features/publish/authority.scenario.ts`. A scripted RPC root, a watch, a serve, an owner, a leaf, a continued leaf, and a resumed leaf run the real `git` and `gh` wrappers over fake clients. The scenario prints `pass authority` when only the root's work-branch push and `gh pr create` reach the fakes. The wrappers refuse the root's `git push origin HEAD:main`, `gh stack merge`, and unconfirmed RPC `gh pr merge`. Every worker or background external publish gets the worker refusal while local commits and local pushes succeed.
- **Interactive TUI confirmation drive.** Run `TMPDIR="$run_tmp" bun src/features/publish/pr/merge-confirmation.scenario.ts`. The scenario drives scripted native TUI roots and ACP TUI roots on `antigravity/gemini-4-neon` through `run.spawnTui`, plus RPC and print-mode negative controls, against fake `git`, `gh`, and `agy` clients. It prints `pass merge-confirmation` and captures `native-phase-b-confirm.screen.txt` and `agy-phase-b-confirm.screen.txt`. It proves that exact PR number input runs one canonical, head-pinned `gh pr merge`. Wrong replies, Enter, Escape, idle `!` commands, prior-session approvals, restored summaries, session exit, target drift between reads, unready PRs, and prohibited forms run zero merges.

## Gotchas

- `~/.pi/agent/bin` is first on the host PATH. Run scenarios through the driver, which strips the live `~/.pi` from PATH so the worktree's own wrappers run.
- A `TMPDIR` longer than 15 characters breaks `herdr-core` or `pi-ow-<pid>.sock` binding because Linux caps `AF_UNIX` socket paths at 107 bytes. Create a short private folder with `mktemp -d /var/tmp/pXXXX` and `chmod 700`, then remove it afterward.
- A broken fake `gh` also exits 1. Assert the refusal text (`merge gate: merge refused.` or the worker refusal) and fake client call counts, not only the exit code.
- With `GH_HOST=github.invalid`, the gate refuses with "could not read what it lands". That proves the wrapper ran, not confirmation or readiness logic.
- When a primary root's control socket does not answer or returns a non-confirmation reply, the gate refuses the merge and never falls back to standalone mode.
