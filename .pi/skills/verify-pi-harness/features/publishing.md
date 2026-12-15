# Publishing

`agent/bin/gh` passes `gh pr merge` unchanged to the real `gh` for a primary or standalone shell. It makes no PR reads, asks for no confirmation and adds no flags.

## Sub-features

- `pr-merge` passes through the caller's selector and flags, including `--auto`, `--admin` and `--match-head-commit`.
- `primary-only` refuses external publishing by delegates, watches, serves and incomplete owned-work identities.
- `other-routes` refuses `gh stack merge`, merges via a `pr` extension, API merges and GraphQL queries from files or stdin for all callers.

## How to get to it (user POV)

- A native or ACP primary, or a human with `agent/bin` first on PATH, runs `gh pr merge <pr> --squash`.
- The primary or its workers run `gh pr create`, `gh pr new`, `gh stack`, `gh api` or `git push` through the wrappers.

## Driving it with the driver

Preconditions:

- Use a separate worktree with `bun install` run. The checks use fake clients and scripted models. Never test with a real merge.
- Use a short private `TMPDIR` to keep socket paths within Linux's 107-byte limit. The driver prints the evidence folder.

Run these checks:

- Run `bun test agent/bin/cmd/gh.test.ts src/features/publish/pr/gh.test.ts src/features/agy/launch/authority.test.ts` for exact argument handling, shell and ACP caller identity, and worker refusals.
- Run `TMPDIR=$(mktemp -d /var/tmp/pXXXX) bun src/features/publish/pr/merge.scenario.ts`. Native and ACP TUI primaries each issue one unchanged merge with no further input. Check `pass merge` and the fake `gh` trace for two merges and no other calls.
- Run `TMPDIR=$(mktemp -d /var/tmp/pXXXX) bun src/features/publish/authority.scenario.ts`. Check `pass authority`: only the RPC primary's work-branch push, PR creation and merge reach the fake clients as publications. Direct pushes to main and stack merges fail. Workers and background jobs can still commit and push locally.

## Gotchas

- `gh` itself can still prompt if a call omits options it needs.
- Check the fake clients' arguments and refusal text, not just exit codes: a broken fake can exit 1 too.
