# Verify the workspace with Turborepo

## Map the work

Use one project per independently checked unit. Keep fixtures and standalone examples in the reviewed manifest list without making them runnable packages. The root project is `//`. Give each extra package its own name, directory, direct dependencies and native gates and tests. Declare package relationships through Bun workspaces.

Review `tools/workspace.ts` independently of `package.json` and `turbo.json`. The Dunst repository uses `tools/workspace.mjs`. The public commands compare Git-visible manifests, Turbo's direct package graph and the full resolved dry plan against that inventory. A check needs every gate as a prerequisite. List separate suites only when another job runs them. Keep public wrappers out of Turbo's task graph.

Use native TypeScript package exports and imports. For Python, keep uv, packages, explicit exports and Make recipes. For Rust, keep Cargo, crate visibility, modules and Just recipes. Before adopting experimental language adapters, compare discovery, stable compiler support, ordering and invalidation against the native commands in a separate conformance run. Do not require nightly Cargo for affected tests.

## Prepare a worktree

Install the runtime pins in the project manifest and the kit's native tools. Run `sh tools/prepare.sh` at the Git root. In Dunst itself, use `sh scripts/prepare.sh`. The command selects installed versions, checks dependencies, and writes a local `.dunst/env.sh`. Source it for raw commands in a new shell. Check in the lockfiles. Ordinary checks validate readiness and refuse missing dependencies.

Prepare once before dispatch. For each linked worktree, use the same command with `--offline`. Share installed Mise runtimes, Bun's package cache, pnpm's store, uv's cache, Cargo's registry and Git downloads, and configured sccache storage. Keep `node_modules`, `.venv`, build output and `.dunst` local. Use private temporary directories and test databases. Never link whole dependency directories between workers.

## Run from the Git root

| Purpose                       | TypeScript           | Python            | Rust              |
| ----------------------------- | -------------------- | ----------------- | ----------------- |
| Edit                          | `bun run dev`        | `make dev`        | `just dev`        |
| All static checks             | `bun run gates`      | `make gates`      | `just gates`      |
| All gates, then tests         | `bun run check`      | `make check`      | `just check`      |
| No task cache reads or writes | `bun run check:cold` | `make check:cold` | `just check-cold` |

Use `dev` while editing. It compares the worktree, including untracked files, with the merge base of `DUNST_BASE` or `main`. It includes affected dependents. Missing bases, empty or ambiguous selections, configuration and unknown files use full verification. Run the required builder check before handoff and the complete check after integration. Raw Turbo commands bypass independent verification.

## Admit a cacheable task

Set `cache: false` explicitly. Workspace verification, aggregates, expiry, directory checks, baseline changes, advisories, integration tests and live services must execute every time. Do not add an agent success cache.

The shipped checks admit only type checking or formatting. They write no artifacts. Include all Git-visible inputs except plain text outside those tools' scope, dependency locks, generated code, aliases and imported files outside source roots. Declare `DUNST_TOOLCHAIN` and `DUNST_CACHE_EPOCH` as inputs. The verifier derives the former from the actual tools and platform. Change the latter to invalidate an environment. Treat any untracked dependency hidden by ignore rules as a reason to disable caching until accounted for.

Use only the local task cache and leave `cacheDir` unset. Trust every worktree that writes to the same cache. A directory override prevents automatic sharing.

## Prove coverage

1. Run native gates and tests and compare their files and outcomes to the public commands. Require at least one real test per suite and check that gate fixtures fail for the intended reasons.
2. Add an unregistered package, omit a manifest or fixture, narrow discovery, drop a prerequisite, replace a command with a no-op and remove an explicit cache policy. In each case the public command must fail before running tests.
3. Prove each admission on the real task in linked worktrees. Require cold work, a cross-worktree hit, an unrelated hit, and misses on source, transitive import, generated file, dependency, environment and toolchain drift. A failing edit must fail with and without reuse. Remove the admission if any proof fails.
