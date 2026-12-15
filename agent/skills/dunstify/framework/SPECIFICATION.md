# Specification

Normative specification for implementing Dunst in any programming language and stack. Terms follow [the glossary](GLOSSARY.md). Rationale lives in [the philosophy](PHILOSOPHY.md).

## Conformance levels

Every requirement sits in one of four layers:

- **Portable invariant (MUST).** Required for any conforming Dunst repository.
- **Current testable policy (SHOULD).** Default strict rule, changeable by architecture decision or paired trial (Experiments).
- **Implementation binding.** Stack-specific tools shown in the shipped kits.
- **Adoption practice.** Optional migration tools for existing repositories.

## Five rules

1. **"The conventional path requires fewer decisions than a shortcut."** Provide one owned wrapper per nuanced API and one layout map per repository. Enforced by Bans, Boundaries, and Lint ceiling.
2. **"Forbidden dependencies fail mechanically."** Reject invalid runtime, layer, cycle, and past-edge imports with tools. Enforced by Boundaries and Types.
3. **"Every durable value has one obvious writer."** Assign each durable value to one client owner that serializes non-atomic writes. Enforced by Bans and Boundaries.
4. **"New product work adds isolated files rather than branches in shared roots."** Register features through reserved files or generated registries. Enforced by Reserved files and Boundaries.
5. **"Exceptions are narrow, explicit, and reviewed as architecture changes."** Scope every override to one file or folder with a reason, approval, and expiry date. Enforced by Expiry, Ledger, and Comments.

## Architecture, ownership, and dependencies

### Layout map and allowed imports

**Portable invariant.** Every Dunst repository publishes a layout map in `CODING_STANDARDS.md` and enforces these import rules mechanically:

- **Runtime directory** (named for execution target, or `src/` if one runtime). Holds all code running there. Imports own files and `shared/`, never another runtime, not even types.
- **Contract** (`shared/`, omitted for one runtime). Types and schemas only. Imports `shared/` only.
- **Entry file** (runtime root). Wires registry and clients. Imports registry and edge files of features, `client/`, `primitives/`, and `shared/`.
- **Registry** (generated file). Lists features from reserved files. Imports feature edge files only.
- **Feature** (`features/<name>/`). One owned unit of product work. Imports own files and edge files of features, `client/`, `primitives/`, and `shared/`.
- **Reserved file** (inside `features/<name>/`). Feature discovery point. Imports match its feature.
- **Client** (`client/<name>/`). Single writer of a durable value or external adapter behind named functions. Imports own files and edge files of clients, `primitives/`, and `shared/`.
- **Primitives** (`primitives/`). Stateless code knowing no feature or external system. Imports own files only.
- **Edge file** (`index.ts`, `__init__.py`, `mod.rs`, or equivalent). Sole file outside code imports at any depth, type-only included. Imports match its folder.
- **Inner module** (file or subfolder inside a feature, client, or `primitives/`). Private part or nested concept with its own edge file. Imports own files and what its parent may import.

Three extra invariants MUST hold: no import cycles, no outside import past an edge file at any depth (type-only included), and no feature, client, or primitive importing the registry or entry file.

Example: isolate the renderer and main process in separate runtime directories.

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

**Portable invariant.** Place new or moved code by the first question that fits:

1. Does it know no feature and no external system, and own no state? Place it in `primitives/`.
2. Does it write a durable value or talk to an external system? Place it in `client/`, inside the client that already owns that value or system.
3. Is it a concept with its own interface? Make it a module folder with an edge file and co-located tests.

Other product code stays in its feature, exporting caller-facing symbols from its edge file.

### Ownership and write serialization

**Portable invariant.** Every durable value (file, stored row, setting, or external record) has one writer in `client/<name>/` exposed through named functions in its edge file. Parse external input with a schema at the program boundary and trust the typed value inside.

When writes are not atomic, such as rewriting a file in place, the owning client MUST run all reads and writes through one in-order queue so no read observes a partial write. See [`templates/fixtures/typescript/sample/src/client/links-store/index.ts`](templates/fixtures/typescript/sample/src/client/links-store/index.ts).

### Deep modules, locality, and the deletion test

**Portable invariant.** Prefer deep modules behind small edge files over shallow layers split by technical kind.

- **Deletion test.** Imagine deleting a module and inlining it. If its complexity vanishes, merge it into its callers. If its complexity reappears across callers, keep it.
- **Locality.** Keep code, tests, and domain rules that change together inside one owned folder.
- **Shallow signals.** Nominate merges and folder splits with four signals, then decide by reading the code and running the deletion test:
   - **Single importer.** One non-edge importer nominates moving the file behind that importer's interface.
   - **Name-stem sibling.** A sibling named `x-y` beside `x` belongs folded into `x` or inside a concept folder `x/`.
   - **Hub.** A file imported by over one-third of its folder's production files stays shared vocabulary rather than forming a subgroup.
   - **Concept count.** Count a file with its test, fixture, and scenario siblings as one concept when splitting a wide folder.
- **Copy scan.** Scan across modules for duplicate top-level definitions or repeated blocks (30 tokens or more via `jscpd`) and consolidate real copies into one owner by the placement order.

## Discovery and registries

**Portable invariant.** Adding or removing a feature MUST NOT require handwritten edits to a shared registry or root router. Generated edits to a shared registry are allowed. Handwritten edits to that registry are forbidden.

Use one of two mechanisms:

1. **Static typed discovery.** The compiler or bundler imports reserved files directly with full static typing and no registry file, such as Vite's `import.meta.glob`. Untyped runtime loaders such as Python's `importlib` do not qualify because they hide types and import edges from static tools.
2. **Generated registry with `--check`.** A deterministic generator scans `features/*/<reserved-file>`, sorts entries, formats output through the repo formatter, and writes the registry. Running it with `--check` MUST exit non-zero on drift and identify the out-of-date registry. Naming the reserved file and write command is a testable remediation policy ([Gate diagnostics and self-tests](#gate-diagnostics-and-self-tests)).

## Bounded context

**Portable invariant.** Bound file read size and directory listing width mechanically, and split by concept.

**Current testable policy.**

- **File size.** At most 5,000 tokens per file (`ceil(bytes / 4)`). Skip binary files, lockfiles (`package-lock.json`, `bun.lock`, `bun.lockb`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `go.sum`, `Gemfile.lock`, `composer.lock`), and files with git attribute `linguist-generated`.
- **Folder width.** At most 20 direct entries per folder under source roots, skipping gitignored paths.
- **Folder rule.** A file over its cap becomes a folder named for its concept, exporting caller-facing symbols from its edge file and placing parts by the placement order, never a suffixed sibling such as `report-utils.ts`. A wide folder groups concepts into concept folders with edge files.

Both gates read `size-limits.txt` at the repo root (`<path> <limit> <reason...>`, space-separated, no spaces in paths).

## Subtraction

**Portable invariant.** Remove dead code, pass-through layers, stray markdown, and workaround comments. Put intent into names, types, assertions, tests, issues, and commit bodies.

**Current testable policy.**

- **Comments gate.** Reject all comments in scanned source files, including doc comments and inline suppression directives. Exempt only a top-of-file license header (`Copyright` or `SPDX-License-Identifier`), a line-1 `#!` shebang, language-required references (`/// <reference` in TypeScript), and linter config files.
- **Markdown gate.** Reject tracked or untracked non-ignored `.md` files outside `markdown-paths.txt`. Run `markdown.sh` from the repo root so `git ls-files` matches paths.
- **Dead code gate.** Enable in `gates` when the language has a tool guaranteeing zero false positives at a documented strict flag (such as `vulture --min-confidence 100` or `cargo machete` with `rustc`).

## Gates, ceiling, bans, and exceptions

### Core and optional gates

Every repository exposes `check` (local gates cheapest first, then tests) and `gates` (local gates without tests).

- **Local portable invariants:** Format (matches formatter), Types (strictest checker mode passes), Boundaries (valid runtime, layer, cycle, and edge-file imports), Bans (no banned API spelling outside its owner), Reserved files (generated registry matches reserved files), and Tests (suite passes).
- **Local testable policies:** Lint ceiling (all enabled stable lints pass), Comments (no disallowed source comments or directives), File size (within 5,000 tokens or cap), Width (within 20 entries or cap), Expiry (no expired exceptions or dates over 90 days ahead), and Markdown (only paths in `markdown-paths.txt`).
- **Optional gates:** Dead code (local, when a strict flag guarantees zero false positives), Test value (CI only, new PR tests kill missed mutants), and UI properties (CI only, generated web UI property runs).

Four portable shell scripts ship in `scripts/`: [`file-size.sh`](scripts/file-size.sh), [`width.sh`](scripts/width.sh), [`expiry.sh`](scripts/expiry.sh), and [`markdown.sh`](scripts/markdown.sh).

### Lint ceiling and ledger

**Current testable policy.** Turn on every stable lint group and relevant plugin at error, including restriction groups. Leave unstable groups (nursery, preview) off.

The linter config is the **ledger**. Every disabled or narrowed rule carries a one-line reason in one of three classes:

- **Collision.** Two rules, or a rule and the formatter or compiler, fail every valid spelling of a construct. Prove collisions with minimal fixtures (`templates/fixtures/<lang>/collisions/`).
- **Standing choice.** Line-count, function-length, and statement-count lints stay off because the 5,000-token cap owns size. Complexity, nesting depth, and parameter count stay on.
- **Explicit approval.** A repo-wide maintainer decision, such as disabling per-file copyright rules when `LICENSE` holds the notice.

### Bans

**Portable invariant.** Every nuanced API (network transport, filesystem writes, environment variables, subprocesses, timers, clocks, locks, effect hooks) gets one owner in `client/` or `primitives/`. Ban every spelling outside that owner inside its runtime directory and fail mechanically with a diagnostic identifying the ban rule and site.

**Current testable policy.** Name the replacement function in each ban diagnostic ([Gate diagnostics and self-tests](#gate-diagnostics-and-self-tests)).

### Exceptions and suppressions

**Portable invariant.** Scope each exception to one file or folder in `size-limits.txt` or the ledger with a concrete reason, maintainer approval, and `until YYYY-MM-DD`.

**Current testable policy.** Exceptions last at most 90 days. [`scripts/expiry.sh`](scripts/expiry.sh) fails expired dates and dates more than 90 days ahead. Inline suppression directives fail the Comments gate. Disguised spellings such as `const oneNote = 1` or `Bun.env` for a banned `process.env` are suppressions and MUST be rejected.

### Gate diagnostics and self-tests

**Portable invariant.** Each gate fails mechanically with a non-zero exit status and prints a diagnostic identifying the violated rule and site. Every repository tests each gate against negative fixtures kept outside scanned paths.

**Current testable policy.** Each gate diagnostic names the remediation: owner, edge file, folder rule, command, or replacement function. Where a compiler emits fixed codes such as rustc's `E0603`, `CODING_STANDARDS.md` maps each code to its remediation. This default is tested against terse rejections in the paired pilot (Experiments).

## Testing

**Portable invariant.**

- Assert observable behavior through the entry file or module edge files, never internal helpers.
- Delete tests of absorbed shallow modules once interface tests cover the deepened module.
- Match test doubles to dependency kind: test in-process code through the merged interface, test local stand-ins (such as an embedded database) directly with no public port, and add a port in the interface for your own remote services or third-party services once two adapters exist (production in `client/`, in-memory or fake in tests).
- **Test value (optional CI).** Run mutation testing on changed files in CI and fail when a newly added test kills no mutant missed by existing tests.

## Adoption mechanisms

Adoption tools stay outside runtime code and carry no dependency on any agent orchestrator:

- **Exemplar first.** Build one clean exemplar per repeated noun before migrating other files.
- **Behavior pinning.** Record CLI, HTTP, and file outputs with [`scripts/pin.ts`](scripts/pin.ts) (`record` and `compare` on `.scenario` files) before refactoring.
- **Monotonic baselines.** Legacy repos use native baselines or a budget script (`tools/budget.ts`, `tools/budget.py`, or `xtask/src/bin/budget.rs`) with `record` (lowers counts only), `check` (fails if counts rise or fall without recording), and `finish` (deletes baselines and restores raw gates at zero). Size and width baselines use `baseline` lines in `size-limits.txt`.
- **Cold-agent probes.** Give a cold agent a one-sentence or two-sentence product prompt naming no files or rules. Judge its diff on five points: valid mapped paths under the reserved filename, exemplar match with an interface test, no handwritten shared-file edits, all gates and new tests pass without suppressions or exceptions, and every gate failure fixed at its cause without workarounds.

## Shipped kit mapping

The Dunst repository ships three reference kits under `templates/`, each tested on a sample app under `templates/fixtures/`. The migration skill bundles the kits; the design skill uses this mapping as a reference.

- **TypeScript (`templates/typescript`, sample `links-api` HTTP server).** Source root `src/`, entry `src/index.ts`, edge file `index.ts`, reserved file `src/features/<name>/route.ts`, generated registry `src/registry.ts` (`bun tools/registry.ts`), sample client `src/client/links-store/index.ts`. Enforced by `oxfmt --check`, `oxlint` (`oxlint.config.ts` with `typeAware`, `typeCheck`, and `anti-slop` plugins), `depcruise src --output-type err-long` (`.dependency-cruiser.json` including `edge-file` and `no-circular`), `tools/bans.ts` plus `rules/no-import-meta-env.yml`, `ast-grep` `rules/no-comments.yml` (`src`), unused locals and parameters in `tsconfig.json`, the four shell scripts in `tools/`, and `tools/gates.test.ts`. Run `bun run check` or `bun run gates`.
- **Python (`templates/python`, sample `tallies` CLI).** Source root `src/app/`, entry `src/app/__main__.py`, edge file `__init__.py` with `__all__`, inner module prefix `_`, reserved file `src/app/features/<name>/_command.py`, generated registry `src/app/registry.py` (`uv run python tools/registry.py`), sample client `src/app/client/tallies/_store.py`. Enforced by `uv run ruff format --check .`, `uv run ruff check .` (`ALL` in `pyproject.toml`, bans via `TID251` and `per-file-ignores`), `uv run basedpyright` (`typeCheckingMode = "all"`), `uv run lint-imports` (`.importlinter`) plus the Makefile naming check, `ast-grep` `rules/no-comments.yml` (`src tests tools`), `uv run vulture src --min-confidence 100`, the four shell scripts in `tools/`, and `tests/test_gates.py`. Run `make check` or `make gates`.
- **Rust (`templates/rust`, sample `notes` CLI).** Source root `src/`, entry `src/main.rs`, edge file `mod.rs` with `pub(crate) use`, inner privacy via plain `mod` and `rustc` `E0603`, reserved file `src/features/<name>/mod.rs`, generated registry `src/features/mod.rs` (`cargo run --quiet --package xtask --bin registry`), sample client `src/client/notes_file/store.rs`. Enforced by `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings` (`[workspace.lints]` in `Cargo.toml` and `clippy.toml` bans with allowlisted file `#![expect(...)]`), `ast-grep` `boundaries.yml` and `no-comments.yml` (`src xtask`), `cargo machete`, `cargo deny --offline check`, the four shell scripts in `tools/`, and `xtask/tests/gates/`. Run `just check` or `just gates`.

## Porting and conformance checklist

Follow these steps to implement Dunst in any other language:

1. **Map source root and edge file.** Identify the build source root and unit import file (or module public exports). Write `CODING_STANDARDS.md` with the layout map and `AGENTS.md` naming `check` and `gates`.
2. **Implement feature discovery.** Use typed static discovery when the build supports it, or write a formatted deterministic registry generator with `--check`.
3. **Pin formatter and strictest type checker.** When two type checkers exist, run both in strictest mode on a sample and choose the stricter one.
4. **Build the lint ceiling and ledger.** Enable all stable lint groups and inner plugin switches at error. Mark line-count, function-length, and statement-count lints as standing choices off while keeping complexity, nesting depth, and parameter count on. Prove collisions with minimal fixtures.
5. **Enforce boundaries at every depth.** Prefer a resolved import-graph checker, or pair compiler visibility with `ast-grep` import rules. Prove with a fixture three folders deep that importing past an edge file fails.
6. **Ban nuanced APIs across all spellings.** Cover network transport, filesystem writes, environment variables, subprocesses, timers, clocks, and locks, each with one owner. Name the replacement function in each ban diagnostic under the default testable policy.
7. **Add the comment check.** Inspect comment and docstring tree-sitter kinds with `ast-grep run --pattern '// x' --lang <language> --debug-query=cst .` and reject all comments except top-of-file license headers and line-1 shebangs.
8. **Install the four portable shell gates.** Copy `file-size.sh`, `width.sh`, `expiry.sh`, and `markdown.sh` into `tools/`. Add `size-limits.txt` and `markdown-paths.txt`. Run `expiry.sh` on `size-limits.txt` and every exception config. Run `markdown.sh` from the repo root.
9. **Add dead-code checking if zero-false-positive.** Enable it only when the tool documents guaranteed unused reporting at a strict flag.
10.   **Write negative-fixture gate tests.** Verify every gate fails on its fixture with the expected message.
11.   **Expose `gates` and `check`.** Run mechanical gates cheapest first in `gates`, followed by tests in `check`.
12.   **Add monotonic baselines for legacy repos.** Use native baselines or implement `record`, `check`, and `finish` in a budget script.
13.   **Validate with cold-agent probes.** Run one cold probe per repeated noun and fix gate, message, or exemplar faults revealed by the five-point rubric.
