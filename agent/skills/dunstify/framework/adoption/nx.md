# Workspace checks with Nx

Default for every repository size and language: use local `nx` (kits pin `24.1.1` in `devDependencies`) with Node 26. No Nx plugins or Cloud. Nx orders work; the native tools still enforce imports, run gates and test behavior.

## Map the work

Give each independently checkable unit a named project, not each folder. Each kit starts with one `app` at `.`. A new feature belongs to it; a separately checked service needs its own root, dependencies, gates and tests. Account for fixtures and nested workspaces explicitly without turning every manifest into a project.

- Without a kit, copy `nx.json` and `tools/verify-workspace.ts` from Dunst. Adapt a template's `package.json` and `tools/workspace.ts` to the native runner.
- Declare targets in `package.json` under `nx`. `gates` runs `native-gates`; `check` depends on `gates` and runs the native suite, including gate fixtures. Never call the public wrappers from their own targets.
- Keep an independent, reviewed inventory in `tools/workspace.ts`: manifest paths, projects, roots, dependencies, commands and prerequisites. Don't derive expectations from Nx. The shared `tools/verify-workspace.ts` compares Git-visible manifests and the resolved graph against that inventory. For a new language, extend manifest discovery and test it.
- For multiple projects the verifier checks every declared project, then runs `nx run-many` for `gates` or `check`. Each project must run its own gates before its tests. List a target in `separate` only when a dedicated job runs it instead of `check`. Prove dependencies against native imports; Nx can miss undeclared Python imports and TypeScript aliases.

**Native-only** requires explicit user approval. Record the reason and how the native runner proves equivalent coverage, ordering and failure propagation. Wire the same public commands to the verified native steps and retain the negative tests. The paired Python pilot intentionally runs native-only in both arms.

## Run from the Git root

[Install the kit](gates.md#the-gates) and its native tools. Use `bun install` for TypeScript or `npm install --ignore-scripts` for Python and Rust. Pin the latest compatible versions when selecting or upgrading tools; commit lockfiles. In CI use `bun install --frozen-lockfile` or `npm ci --ignore-scripts` and run the same public `check` noninteractively.

| Kit        | Gates only      | Gates then tests | Native suite             |
| ---------- | --------------- | ---------------- | ------------------------ |
| TypeScript | `bun run gates` | `bun run check`  | `bun test`               |
| Python     | `make gates`    | `make check`     | `uv run pytest -q`       |
| Rust       | `just gates`    | `just check`     | `cargo test --workspace` |

Both public commands run `node tools/workspace.ts` with `gates` or `check`. It validates coverage and the native gate block **before** dispatching `nx run app:gates` or `nx run app:check`. With **no arguments** it verifies only. Raw `nx run` and direct native commands skip this independent check.

## Cache policy

**Start uncached.** Never cache workspace verification, `gates`, `check`, other aggregates, baseline changes, expiry, Git- or directory-sensitive checks, live services or external advisories. Even a full file hash misses an empty directory. Keep affected-only execution and remote caches off until compared with full checks.

**Opt in one deterministic task at a time.** Split compilation, type checking, linting or hermetic tests into a separate native target only if you can account for every input. Keep it in the prerequisite chain. Set `cache: true`, `inputs` and `outputs` on the Nx target. In `tools/workspace.ts`, add `cache: { inputs, outputs }` beside its `command` or `script`. Write the reviewed values independently; the verifier rejects drift. Use `outputs: []` for a check that writes nothing.

Declare at least one direct input object, e.g. `inputs: [{ fileset: "{projectRoot}/source" }, { runtime: "node --version" }]`. The verifier rejects string inputs (even paths) and `{ input: ... }` because named inputs can change without changing the target. It also rejects `dependentTasksOutputFiles`, which relies on other tasks' output declarations.

**Git worktrees:** Nx 24.1.1 shares local results across worktrees and clones automatically when it can identify the same workspace and write to a private `~/.nx` outside the shared temporary directory. Leave cache and workspace-data paths unset. No symlinks, daemon or Nx Cloud needed. If sharing is unavailable, expect a cold run. Trust every checkout that can write to that cache.

**Prove reuse** in disposable linked worktrees. Run cold in one, then verify a local hit and restored outputs in the other. Change each relevant source, dependency, generated or ignored input, tool version, lockfile, patch, environment setting and platform in turn. Compare diagnostics and outputs with `NX_SKIP_NX_CACHE=true` on the public command; unrelated changes should still hit. A lockfile alone won't catch missing installed declarations. Keep a regression test and run periodic cold checks. If a result can go stale, keep it uncached.

## Prove coverage

1. Run `bun run native-gates`, `make native-gates` or `just native-gates` and the native suite for each unit. Run each project's targets independently, then the public commands. Verify the same source and tests ran. A failing gate must stop tests; a failing test must fail `check`.
2. In disposable copies, add and remove a manifest, leave a project unmapped, drop a prerequisite or leave it pointing at a missing target, replace a target or native gate with a no-op and enable caching. Keep a negative fixture for each. Require the public check to reject each change for the expected reason before running tasks.
3. For migrations, preserve the literal `native-gates` block the [budget tool](gates.md#the-baseline) switches. Test `record`, rejection of increases, and `finish` at zero. Verify the public check with the baseline and again after restoring raw gates; never baseline workspace drift.
