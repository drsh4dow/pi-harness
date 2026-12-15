# Coding standards

`just check` runs gates then tests. `just gates` skips tests. `[workspace.lints]` in `Cargo.toml` lists disabled lints with reasons.

Both commands verify workspace coverage before running Nx. Raw Nx skips this check. For new projects or manifests, review `package.json` and `tools/workspace.ts` together. Run `node tools/workspace.ts` to verify without running tasks.

## Layout map

One runtime: `src/`, no `shared` crate. Cross folders only through edge files: `use crate::client::<fill-store-owner>::<fill-store-function>;`.

| Noun | Place | Job | Writes | Allowed imports |
| --- | --- | --- | --- | --- |
| Entry file | `src/main.rs` | Declare `client`, `features` and `primitives`; call features | none | edge files |
| Registry | `src/features/mod.rs` | One generated `pub(crate) mod` per feature folder | none | feature folders |
| Feature | `src/features/<name>/` | Product work: <fill-features> | none | own files, features, `crate::client`, `crate::primitives` |
| Reserved file | `src/features/<name>/mod.rs` | Feature edge file | as feature | as feature |
| Client `<fill-store-owner>` | `src/client/<fill-store-owner>/` | Sole writer | <fill-store-file> | own files, clients, `crate::primitives` |
| Primitives | `src/primitives/` | Stateless, independent of features and external systems | none | own files |
| Edge file | `mod.rs` at every depth in features, clients and primitives | Declarations and re-exports | as folder | as folder |
| Inner module | Nested file or folder in those layers | Private concept | as parent | own files, parent's imports |
| Tooling | `xtask/`, `tools/`, `gates/fixtures/`, root configs | Generator, budget, gates, `xtask/tests/gates/` and fixtures | none | outside `src/` |

Declare children with `pub(crate) mod` in `src/features/mod.rs`, `src/client/mod.rs` and `src/primitives/mod.rs`. Below those, use plain `mod`, mark inner items `pub(crate)` and re-export public names with `pub(crate) use`.

## Placement order

First match for new or moved code:

1. Stateless and independent of features and external systems: `src/primitives/`.
2. Writes a durable value or knows an external system: its existing owner in `src/client/`.
3. Concept with its own interface: a module with its tests inside.

Keep the rest in its feature. Export the public interface from the edge file.

## Folder rule

Unless exempt, turn oversized files into folders named for their concepts. Re-export through `mod.rs` and apply placement order to the parts. Never add siblings like `store_utils.rs`. Group wide folders by concept the same way.

## Adding a feature

Add `src/features/<name>/mod.rs` with declarations and re-exports. Run `cargo run --quiet --package xtask --bin registry`. Never edit `src/features/mod.rs` by hand.

## Bans

Each `clippy.toml` ban names a replacement function. Give each owner one file: `#![expect(clippy::disallowed_types, reason = "...")]` (or `disallowed_methods` or `disallowed_macros`) exempts the whole file from **every** ban of that lint. Put the attribute first and list the file under `ignores` for `lint-levels-live-in-cargo-toml` in `boundaries.yml`. `xtask/clippy.toml` omits bans because tooling runs commands and writes files.

## Rules and their gates

| Rule | Gate | Fix |
| --- | --- | --- |
| Formatting | `cargo fmt --all --check` | `Diff in`: run `cargo fmt --all` |
| All ceiling lints; nesting ≤5 | `cargo clippy --workspace --all-targets -- -D warnings`, `[workspace.lints]` in `Cargo.toml`, `clippy.toml` | Follow `help:`. Ask the user about unsuitable lints |
| Types | Same Clippy run | `error[E…]`: use `rustc --explain <code>` and fix the type |
| Enter through `mod.rs` | rustc visibility | `E0603`: import the re-export or add `pub(crate) use` in `mod.rs` |
| Only mapped paths and imports in `src/` | `ast-grep scan --rule boundaries.yml src xtask` | |
| Banned APIs only in owners | Same Clippy run | |
| No source comments | `ast-grep scan --rule no-comments.yml src xtask` | |
| ≤5,000 tokens/file (`ceil(bytes / 4)`) | `sh tools/file-size.sh size-limits.txt` | |
| ≤20 entries/folder | `sh tools/width.sh size-limits.txt src xtask/src` | |
| Registry matches feature folders | `cargo run --quiet --package xtask --bin registry -- --check` | |
| No expired exceptions | `sh tools/expiry.sh size-limits.txt boundaries.yml` | |
| Markdown only in `markdown-paths.txt` paths | `sh tools/markdown.sh markdown-paths.txt` | |
| No unused dependencies | `cargo machete` | Delete from manifest |
| Allowed licenses, known sources, no advisories | `cargo deny --offline check`, `deny.toml` | Upgrade or ask the user about licenses or advisories |
| Passing tests | `cargo test --workspace` | Fix code; change tests only for intended behavior changes |
| Each fixture fails with the expected message | `xtask/tests/gates/` in `cargo test` | |

## Rules that need judgment

- Parse incoming data into a type. Trust it inside.
- Give each new external system or durable value a client. Name its function in the `clippy.toml` ban.
- Test observable behavior through module edge files.
- Give exceptions a reason and an `until` date at most 90 days out. Use `size-limits.txt` or an owner-style `#![expect]` whose `ignores` line in `boundaries.yml` ends `# <reason>, until <date>`.
- `rust-toolchain.toml` pins rustc, Clippy and rustfmt. Upgrade separately with the required ledger changes. `just tools` installs pinned ast-grep, cargo-deny and cargo-machete and fetches the database for `cargo deny --offline check`.
