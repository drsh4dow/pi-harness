# Specification

[Glossary](GLOSSARY.md) · [Philosophy](PHILOSOPHY.md) · [Kit mapping](#shipped-kit-mapping) · [Porting checklist](#porting-and-conformance-checklist)

## Conformance levels

- **MUST: portable invariant.** Required in every stack.
- **SHOULD: current testable policy.** Default unless changed by architecture decision or paired trial.
- **Implementation binding.** Stack-specific enforcement tools.
- **Adoption practice.** Optional migration technique.

## Five rules

1. **Make the conventional path require fewer decisions than a shortcut:** one layout map, one wrapper per nuanced API. Gates: Bans, Boundaries, Lint ceiling.
2. **Reject [forbidden imports](#layout-map-and-allowed-imports) mechanically.** Gates: Boundaries, Types.
3. **Give each durable value [one writer](#ownership-and-write-serialization).** Gates: Bans, Boundaries.
4. **[Discover features](#discovery-and-registries) by filename, not branches in shared roots.** Gates: Reserved files, Boundaries.
5. **Review [scoped, dated exceptions](#exceptions-and-suppressions) as architecture changes.** Enforce through Expiry, Ledger and Comments.

## Architecture, ownership, and dependencies

### Layout map and allowed imports

**MUST.** Map paths, writers and allowed imports in `CODING_STANDARDS.md`. Enforce imports mechanically.

Put each target's code in a runtime directory named for it. Import only within that runtime or from `shared/`, never across runtimes. For one runtime, use `src/` without `shared/`.

If a framework constructs its API from a pure domain model, map that package as a shared contract. Clients may import only the API and value schemas, not the model directly. Everything reachable from the API must be safe to ship to clients. Keep credentials, live adapters and persistence in the owning runtime.

**Cross boundaries only through edge files.** Nested concepts have their own edges. All rules apply at every depth, even for types.

| From                                                      | Allowed imports                                                |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| Contract (`shared/`, types, schemas and API declarations) | `shared/` only                                                 |
| Entry file (runtime root)                                 | Registry, features, `client/`, `primitives/`, `shared/`        |
| Registry                                                  | Feature edge files only                                        |
| Feature (`features/<name>/`), including reserved file     | Own files, other features, `client/`, `primitives/`, `shared/` |
| Client (`client/<name>/`)                                 | Own files, other clients, `primitives/`, `shared/`             |
| Primitives (`primitives/`)                                | Own files only                                                 |
| Edge file (`index.ts`, `__init__.py`, `mod.rs`, etc.)     | Same as its folder                                             |
| Inner module                                              | Own files and what its parent may import                       |

No cycles. Features, clients and primitives cannot import the registry or entry file.

Example with two runtimes:

```text
electron-renderer/
	features/
	client/
	primitives/
electron-main/
	startup/
	notifications/
	update/
shared/
```

### Placement order

**MUST.** Place new or moved code by first match:

1. Stateless and independent of features and external systems: `primitives/`.
2. Durable write or external interaction: reuse the owning client in `client/`.
3. Concept with its own interface: module folder with edge file and tests.
4. Other product code: its feature. Export public symbols through the feature edge.

### Ownership and write serialization

**MUST.** Give each durable value (file, row, setting or external record) one writer in `client/<name>/`. Expose writers and external adapters as named functions through the client edge. Parse external input against a schema at the program boundary; trust typed values inside.

For non-atomic writes (e.g. in-place rewrites), the owner routes **all reads and writes through one in-order queue**. No read may see a partial write. See the [links store](templates/fixtures/typescript/sample/src/client/links-store/index.ts).

### Deep modules, locality, and the deletion test

**MUST.** Prefer deep modules with small edges over technical layers. Keep code, tests and rules that change together in one owned folder. Inspect before grouping:

- **Single importer:** consider hiding a file behind its sole non-edge importer.
- **Name-stem sibling:** consider folding `x-y` into adjacent `x` or `x/`.
- **Hub:** keep a file shared if more than one-third of its folder's production files import it.
- **Concept count:** when splitting, count a file with its tests, fixtures and scenarios as one concept.

**Deletion test.** Read the code. Would inlining make complexity disappear? Merge. Would it spread across callers? Keep the module.

**Copy scan.** Find duplicate top-level definitions or repeated blocks of at least 30 tokens across modules (`jscpd`). Consolidate real copies under one owner by placement order.

## Discovery and registries

**MUST.** Add or remove features without hand-editing a shared registry or root router. Never hand-edit generated registries. Choose one:

1. **Static typed discovery.** Compiler or bundler imports reserved files directly with full static typing, no registry file (e.g. Vite's `import.meta.glob`). Untyped runtime loaders such as Python's `importlib` hide import edges and don't qualify.
2. **Generated registry.** Deterministically scan `features/*/<reserved-file>`, sort, format with the repository formatter and write. On drift, `--check` exits non-zero and names the stale registry. The [diagnostic policy](#gate-diagnostics-and-self-tests) adds the reserved filename and write command.

## Bounded context

**MUST.** Mechanically cap file size and directory width. Split by concept.

**SHOULD.** Both gates read root `size-limits.txt`: `<path> <limit> <reason...>` (space-separated, no spaces in paths).

- **File size.** At most 5,000 tokens per file (`ceil(bytes / 4)`). Skip binaries, files with the `linguist-generated` Git attribute and lockfiles (`package-lock.json`, `bun.lock`, `bun.lockb`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `go.sum`, `Gemfile.lock`, `composer.lock`).
- **Width.** At most 20 direct entries per folder under source roots, skipping gitignored paths.
- **Folder rule.** Turn an oversized file into a folder named for its concept. Group wide folders' contents by concept. Export public symbols through edges. Split by [placement order](#placement-order), never into suffixed siblings like `report-utils.ts`.

## Subtraction

**MUST.** Remove dead code, pass-through layers, stray Markdown and workaround comments. Express intent in names, types, assertions, tests, issues and commit bodies.

**SHOULD.**

- **Comments.** Reject all scanned source comments, including docs and inline suppressions. Exempt only top-of-file license headers (`Copyright` or `SPDX-License-Identifier`), line-1 `#!` shebangs, required language references (`/// <reference` in TypeScript) and linter configs.
- **Markdown.** Run `markdown.sh` from the repository root. Reject tracked and non-ignored untracked `.md` files outside `markdown-paths.txt`.
- **Dead code.** Enable locally only with a documented strict flag guaranteeing zero false positives (e.g. `vulture --min-confidence 100` or `cargo machete` with `rustc`).

## Gates, ceiling, bans, and exceptions

### Core and optional gates

**MUST.** A linked worktree can start work offline after primary preparation. Share immutable stores and reviewed results. Isolate installations, build output and temporary state. Verify the selected runtime, dependency pins and actual source and test discovery before handoff.

**MUST.** Expose `dev` for edits and affected dependents, `gates` for local checks without tests, `check` for gates then tests, and `check:cold` for the same work without task reuse. Fall back to full checks on uncertain selection.

**MUST.** Cover every independently checkable unit with named gates and tests. Verify coverage independently of the task graph. Reject missing work, changed commands, broken prerequisites and unreviewed caching before dispatch. Keep coverage and aggregates uncached. Cache only tasks proven deterministic across worktrees.

**Default binding:** [Turbo](adoption/turbo.md) in development dependencies for every size and language. Only explicit user approval permits a native-only runner with equivalent coverage.

- **Required locally:** Format (matches formatter), Types (strictest mode), Boundaries (runtime, layer, cycle and edge rules), Bans (all spellings), Reserved files (generated registry current). Tests must pass in `check` only.
- **SHOULD pass locally:** [Lint ceiling](#lint-ceiling-and-ledger), [Comments and Markdown](#subtraction), [File size and Width](#bounded-context), [Expiry](#exceptions-and-suppressions).
- **Optional:** [Dead code](#subtraction) locally; [Test value](#testing) and generated web UI property checks in CI only.

Portable scripts: [`file-size.sh`](scripts/file-size.sh), [`width.sh`](scripts/width.sh), [`expiry.sh`](scripts/expiry.sh), [`markdown.sh`](scripts/markdown.sh).

### Lint ceiling and ledger

**SHOULD.** Enable all stable groups (including restrictions) and relevant plugins at error. Leave unstable groups (nursery, preview) off. In the linter config (**ledger**), give each disabled or narrowed rule a one-line reason:

- **Collision.** No spelling satisfies two rules or a rule and the formatter or compiler. Prove with minimal fixtures in `templates/fixtures/<lang>/collisions/`.
- **Standing choice.** The 5,000-token cap replaces line-count, function-length and statement-count lints. Keep complexity, nesting depth and parameter count on.
- **Explicit approval.** Repository-wide maintainer decision, e.g. `LICENSE` replaces per-file copyright notices.

### Bans

**MUST.** Give each nuanced API one owner in `client/` or `primitives/` per runtime. Cover network transport, filesystem writes, environment variables, subprocesses, timers, clocks, locks and effect hooks. Mechanically reject every spelling outside its owner.

**SHOULD.** Name the replacement function in each [ban diagnostic](#gate-diagnostics-and-self-tests).

### Exceptions and suppressions

**MUST.** Limit each exception to one file or folder. Record a concrete reason, maintainer approval and `until YYYY-MM-DD` in `size-limits.txt` or the ledger. Reject disguised suppressions (`const oneNote = 1`, `Bun.env` for banned `process.env`).

Review aliases, extra layers, obscure expressions and reordered work introduced solely to satisfy lint. A style fix isn't a suppression. Prefer a clear, compliant fix. If none fits, keep the rule on, report the code and diagnostic, and seek explicit approval for the narrowest [ledger change](#lint-ceiling-and-ledger).

**SHOULD.** Limit exceptions to 90 days. [`scripts/expiry.sh`](scripts/expiry.sh) rejects expired dates and dates over 90 days ahead. The Comments gate rejects inline suppressions.

### Gate diagnostics and self-tests

**MUST.** Each failing gate exits non-zero and names the rule and site. Test each with negative fixtures outside scanned paths. For a new, changed or problematic gate, pair the targeted failure with an idiomatic example that must pass.

**SHOULD.** Name the remedy: owner, edge file, folder rule, command or replacement function. Map fixed compiler codes (e.g. rustc `E0603`) to remedies in `CODING_STANDARDS.md`. The paired pilot compares these diagnostics with terse rejections.

## Testing

**MUST.** Test observable behavior through entry or edge files, never internal helpers.

- **In-process:** test through the merged interface, then delete superseded shallow-module tests once covered.
- **Local stand-in** (e.g. embedded database): test directly, no public port.
- **Remote or third-party service:** add a port once two adapters exist (production in `client/`, in-memory or fake in tests).

**Test value (optional CI).** Mutate changed files. Fail if any new test kills no mutant missed by existing tests.

## Adoption mechanisms

Keep adoption tools outside runtime code and independent of agent orchestrators.

- **Exemplars.** Before migration, build one example per recurring layout role (feature, client, etc.).
- **Behavior pins.** Review `.scenario` files first: they can execute shell commands and read files. With [`scripts/pin.ts`](scripts/pin.ts), `record` CLI, HTTP and file outputs before refactoring and `compare` afterward.
- **Monotonic baselines.** Use native baselines or `tools/budget.ts`, `tools/budget.py` or `xtask/src/bin/budget.rs`. `record` only lowers counts. `check` rejects increases and unrecorded decreases. At zero, `finish` deletes baselines and restores raw gates. For size and width use `baseline` lines in `size-limits.txt`.

**Cold-agent probes.** Give a fresh agent a one- or two-sentence product request naming no files or rules. Require all five:

1. Mapped paths and reserved feature filename.
2. Exemplar followed, interface test included.
3. No manual shared-file edits.
4. Gates and new tests pass without suppressions or exceptions.
5. Gate failures fixed at the cause, no workarounds. Review whether lint alone prompted an unnecessary alias, layer, obscure expression or change in execution order.

## Shipped kit mapping

Each kit defines one root project, `//`. The public commands verify the workspace before Turbo runs native tools, including the four scripts in `tools/`. Conformance tests run against `templates/fixtures/<language>/sample/`.

### TypeScript

`templates/typescript` · `links-api` HTTP server · `bun run gates` or `bun run check`

- **Layout:** root `src/`, entry `src/index.ts`, edge `index.ts`, sample client `src/client/links-store/index.ts`.
- **Discovery:** `bun tools/registry.ts` maps `src/features/<name>/route.ts` to `src/registry.ts`.
- **Format, lint and types:** `oxfmt --check`, `oxlint` (`oxlint.config.ts`: `typeAware` and `typeCheck` options, `anti-slop` plugins). `tsconfig.json` checks unused locals and parameters.
- **Boundaries:** `depcruise src --output-type err-long` (`.dependency-cruiser.json`: `edge-file`, `no-circular`).
- **Bans and comments:** `tools/bans.ts` plus `rules/no-import-meta-env.yml`; `ast-grep` checks `rules/no-comments.yml` on `src`.
- **Gate tests:** `tools/gates.test.ts`.

### Python

`templates/python` · `tallies` CLI · `make gates` or `make check`

- **Layout:** root `src/app/`, entry `src/app/__main__.py`, edge `__init__.py` with `__all__`, sample client `src/app/client/tallies/_store.py`.
- **Discovery:** `uv run python tools/registry.py` maps `src/app/features/<name>/_command.py` to `src/app/registry.py`.
- **Format, lint and types:** `uv run ruff format --check .`, `uv run ruff check .` (`ALL` in `pyproject.toml`), `uv run basedpyright` (`typeCheckingMode = "all"`).
- **Boundaries:** `uv run lint-imports` (`.importlinter`) and the Makefile check for the `_` prefix on inner modules.
- **Bans and comments:** Ruff `TID251` and `per-file-ignores`; `ast-grep` checks `rules/no-comments.yml` on `src tests tools`.
- **Dead code:** `uv run vulture src --min-confidence 100`.
- **Gate tests:** `tests/test_gates.py`.

### Rust

`templates/rust` · `notes` CLI · `just gates` or `just check`

- **Layout:** root `src/`, entry `src/main.rs`, edge `mod.rs` with `pub(crate) use`, sample client `src/client/notes_file/store.rs`.
- **Discovery:** `cargo run --quiet --package xtask --bin registry` maps `src/features/<name>/mod.rs` to `src/features/mod.rs`.
- **Format and lint:** `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` (`[workspace.lints]` in `Cargo.toml`).
- **Boundaries:** plain `mod` keeps inner modules private (`rustc` `E0603`). `ast-grep` checks `boundaries.yml` on `src xtask`.
- **Bans and comments:** `clippy.toml` with allowlisted file `#![expect(...)]`; `ast-grep` checks `no-comments.yml` on `src xtask`.
- **Dependencies:** `cargo machete`, `cargo deny --offline check`.
- **Gate tests:** `xtask/tests/gates/`.

## Porting and conformance checklist

1. Map source roots and edges or public exports in `CODING_STANDARDS.md`. Name `check` and `gates` in `AGENTS.md`.
2. Prefer static typed [discovery](#discovery-and-registries); otherwise generate with `--check`.
3. Pin the formatter and strictest type checker. Compare checkers on the same sample in strictest mode.
4. Build the [lint ceiling and ledger](#lint-ceiling-and-ledger), including inner plugin switches at error and minimal collision fixtures.
5. Enforce [boundaries](#layout-map-and-allowed-imports) with a resolved import graph or compiler visibility plus `ast-grep`. Prove an edge bypass fails three folders deep.
6. Cover every spelling in [bans](#bans). Name replacements by default.
7. Enforce the [comment policy](#subtraction). Inspect comment and docstring tree-sitter kinds with `ast-grep run --pattern '// x' --lang <language> --debug-query=cst .`.
8. Install the [four portable scripts](#core-and-optional-gates) in `tools/`. Add `size-limits.txt` and `markdown-paths.txt`. Run `expiry.sh` on `size-limits.txt` and every exception config; run `markdown.sh` from the root.
9. Check [dead code](#subtraction) only with a documented zero-false-positive guarantee.
10.   Verify each gate rejects a negative fixture with the expected message.
11.   Prove [workspace coverage](adoption/turbo.md#prove-coverage) through `gates` and `check`.
12.   For legacy repositories, add [monotonic baselines](#adoption-mechanisms).
13.   Run one cold-agent probe per recurring layout role. Fix gate, message or exemplar faults exposed by the [five criteria](#adoption-mechanisms).
