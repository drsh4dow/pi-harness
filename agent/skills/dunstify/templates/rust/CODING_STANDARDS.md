# Coding standards

`just gates` holds every rule a tool can check, and `just check` runs it and then the tests. This file holds the layout, the gate behind each rule, and the rules that need judgment. The ledger, `[workspace.lints]` in `Cargo.toml`, holds each lint that is off with its reason. `clippy.toml` holds each ban with the function to call.

## Layout map

One runtime, so the crate's `src/` is the runtime directory and no `shared` crate exists.

| Noun | Place | Job | Writer | Imports |
| --- | --- | --- | --- | --- |
| Entry file | `src/main.rs` | declares `client`, `features` and `primitives`, and calls features | none | edge files |
| Registry | `src/features/mod.rs` | one `pub(crate) mod` line per feature folder, written by `cargo run --quiet --package xtask --bin registry` | none | feature folders |
| Feature | `src/features/<name>/`: <fill-features> | one owned folder of product work | none | its own files, edge files of features, `crate::client`, `crate::primitives` |
| Reserved file | `src/features/<name>/mod.rs` | the feature's edge file | as a feature | as a feature |
| Client `<fill-store-owner>` | `src/client/<fill-store-owner>/` | the one writer of <fill-store-file> | <fill-store-file> | its own files, client edge files, `crate::primitives` |
| Primitives | `src/primitives/` | knows no feature and no outside system, owns no state | none | its own files |
| Edge file | `mod.rs` in every folder of a feature, a client or `src/primitives/` | the one file outside code reaches: `mod` lines and `pub(crate) use` re-exports | as its folder | as its folder |
| Inner module | any file or folder inside a feature, a client or `src/primitives/` | a concept, declared with plain `mod` | as its parent | its own files and what its parent may import |
| Tooling | `xtask/`, `tools/`, `gates/fixtures/`, root config files | the registry generator, the budget script, the gate scripts, the gate test `xtask/tests/gates/` and its fixtures | none | outside `src/` |

`src/features/mod.rs`, `src/client/mod.rs` and `src/primitives/mod.rs` declare each child with `pub(crate) mod`. Every folder below them declares its inner modules with plain `mod` and re-exports what callers use with `pub(crate) use`. Items in inner files are `pub(crate)`. Reach another folder through its edge file, as in `use crate::client::<fill-store-owner>::<fill-store-function>;`.

## Placement order

Place new or moved code by the first question that fits:

1. Does it know no feature and no outside system, and own no state? It goes in `src/primitives/`.
2. Does it write a durable value or know an outside system? It goes in `src/client/`, in the client that already owns that value or system.
3. Is it a concept with its own interface? It becomes its own module, with its tests inside.

The rest stays in its feature, and what callers use sits in its edge file.

## Folder rule

A file holds at most 5,000 tokens, counted as its bytes divided by 4, and a folder at most 20 entries. A file over the cap becomes a folder named for its concept, with what callers use re-exported from its `mod.rs` and its parts placed by the placement order, never a suffixed sibling such as `store_utils.rs`. A folder over the cap groups its entries into such folders. A file stays whole past the cap only with an exception.

## Adding a feature

Add `src/features/<name>/mod.rs` with its `mod` lines and re-exports, then run `cargo run --quiet --package xtask --bin registry`. Never edit `src/features/mod.rs` by hand.

## Bans

`clippy.toml` bans each API that takes judgment, and each reason names the function to call. The owner's one file starts with `#![expect(clippy::disallowed_types, reason = "...")]`, or `disallowed_methods` or `disallowed_macros`, and is listed under `ignores` of `lint-levels-live-in-cargo-toml` in `boundaries.yml`. The attribute exempts its file from every entry of that lint, so each owner gets a file of its own. `xtask/clippy.toml` holds no bans, since xtask runs commands and writes files by design.

## Rules and their gates

| Rule | Gate | What it prints and the fix |
| --- | --- | --- |
| Code is formatted. | `cargo fmt --all --check` | `Diff in <file>`: run `cargo fmt --all`. |
| Every lint of the ceiling holds, and a block nests at most 5 deep. | `cargo clippy --workspace --all-targets -- -D warnings`, ledger `[workspace.lints]` in `Cargo.toml`, `clippy.toml` | `error:` with the lint's name, such as `clippy::dbg-macro`: follow its `help:` line. A lint that is wrong for this repo goes to the user. |
| The code type-checks. | the same clippy run | `error[E0308]: mismatched types`, or another `error[E…]`: fix the type. `rustc --explain <code>` explains each one. |
| Code outside a folder reaches it only through its `mod.rs`. | rustc visibility | `error[E0603]: module \`<name>\` is private`: import what the folder's `mod.rs` re-exports, or add the `pub(crate) use` there. |
| `src/` holds the rows of the map, and each row imports only its Imports column. | `ast-grep scan --rule boundaries.yml src xtask` | each rule's message names the fix |
| Each API in `clippy.toml` belongs to its owner. | the same clippy run | `use of a disallowed method`, `type` or `macro`, with a note naming the function to call |
| No comments in `src/` or `xtask/`. | `ast-grep scan --rule no-comments.yml src xtask` | `Delete this comment.` |
| A file holds at most 5,000 tokens, counted as its bytes divided by 4. | `sh tools/file-size.sh size-limits.txt` | `<path> is <n> tokens, over the cap of <cap>`, which names the folder rule |
| A folder holds at most 20 entries. | `sh tools/width.sh size-limits.txt src xtask/src` | `<path> holds <n> entries`, which names the folder rule |
| The registry matches the feature folders. | `cargo run --quiet --package xtask --bin registry -- --check` | `src/features/mod.rs differs from the folders under src/features/` |
| An exception ends by its `until` date. | `sh tools/expiry.sh size-limits.txt boundaries.yml` | `expired on <date>` |
| Markdown lives only in the paths of `markdown-paths.txt`. | `sh tools/markdown.sh markdown-paths.txt` | `<path> is markdown outside markdown-paths.txt` |
| No dependency goes unused. | `cargo machete` | `<crate> -- <manifest>:` and the dependency: delete it from the manifest. |
| Each dependency has an allowed license, a known source and no advisory. | `cargo deny --offline check`, `deny.toml` | `error[rejected]`, `error[vulnerability]` and the other `error[…]` codes: upgrade the crate, or take the license or advisory to the user. |
| Tests pass. | `cargo test --workspace` | `test result: FAILED`: fix the code, or the test when the behavior changed on purpose. |
| Each gate fails on its fixture with its message. | `xtask/tests/gates/` in `cargo test` | the gate and the message it missed |

## Rules that need judgment

- Parse data where it crosses into the program into a type, and trust the type inside.
- A new outside system or durable value gets its own client with a named function, and a ban in `clippy.toml` whose reason names it.
- Tests assert what a caller sees through a module's edge file.
- An exception carries its reason and an `until` date at most 90 days out: a line of `size-limits.txt`, or an owner-style `#![expect]` with its `ignores` line in `boundaries.yml` ending `# <reason>, until <date>`.
- `rust-toolchain.toml` pins rustc, clippy and rustfmt, and `just tools` pins ast-grep, cargo-deny and cargo-machete and fetches the advisory database that `cargo deny --offline check` reads. A new toolchain changes the lint list, so upgrade it in a commit of its own with the ledger lines its check asks for.
