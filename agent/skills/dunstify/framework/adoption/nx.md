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

Start uncached. Never cache coverage, aggregates, baseline changes, expiry, Git- or directory-sensitive checks, live services or external advisories. Even a full file hash misses an empty directory. Keep affected-only execution and remote caches off until compared with full checks.

Before admitting a deterministic task, test cold and warm execution in a disposable copy. Change each relevant source, dependency, generated input, tool version, lockfile, patch, environment setting and platform in turn. Verify selection, diagnostics and restored outputs against `--skip-nx-cache`; unrelated changes should still hit. If a result can go stale, keep it uncached. Require trusted cache writers and periodic cold runs.

## Prove coverage

1. Run `bun run native-gates`, `make native-gates` or `just native-gates` and the native suite for each unit. Run each project's targets independently, then the public commands. Verify the same source and tests ran. A failing gate must stop tests; a failing test must fail `check`.
2. In disposable copies, add and remove a manifest, leave a project unmapped, drop a prerequisite or leave it pointing at a missing target, replace a target or native gate with a no-op and enable caching. Keep a negative fixture for each. Require the public check to reject each change for the expected reason before running tasks.
3. For migrations, preserve the literal `native-gates` block the [budget tool](gates.md#the-baseline) switches. Test `record`, rejection of increases, and `finish` at zero. Verify the public check with the baseline and again after restoring raw gates; never baseline workspace drift.
