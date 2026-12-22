# Rust

## Kit

[Rust template](../templates/rust/) and [notes CLI](../templates/fixtures/rust/sample/): [single runtime](../SPECIFICATION.md#shipped-kit-mapping), [pinned compiler](../templates/rust/rust-toolchain.toml), just 1.59.0 and [justfile tools](../templates/rust/justfile).

1. [Apply the `rust` kit](gates.md#the-gates). For migrations, format separately first: `cargo +1.99.1 fmt --all`.
2. Merge manifests by hand. Add kit members and both lint tables to the [workspace manifest](../templates/rust/Cargo.toml); set `workspace = true` under `[lints]` in each member. Include `xtask` in Dockerfiles and builds listing members.
3. [Fill](../templates/fixtures/rust/sample-fills.json) crate, features and file owner. Match `boundaries.yml` owner paths to `clippy.toml` functions. Even messages without placeholders (settings, clocks, scheduling, subprocesses) must name real client functions.
4. Review the ledger with maintainers. `xtask` assumes approval to disable `question_mark_used`, `single_call_fn` and `unused_crate_dependencies`. Adapt code for any retained lints.
5. At workspace root, run `sh tools/prepare.sh` for [workspace checks](turbo.md). `just tools` installs pins via `cargo install --locked` and fetches the advisory database. On clean new projects, [finish](#baseline) removes the migration binary and `serde_json` dependency.

## Source root and edge file

**Multiple runtimes:** use binary-only crates in one workspace, each depending on the `shared` library. Binaries expose no library for cross-runtime imports (`E0432`). In `shared/src/lib.rs`, use `pub mod` for contracts; Clippy `pub_use` rejects `pub use`.

**Inside a crate**, expose only [edge files](../templates/fixtures/rust/sample/src/features/notes/mod.rs):

- Declare each layer's children with `pub(crate) mod`.
- In feature or client `mod.rs`, use `mod summary;` and `pub(crate) use summary::summarize;`. Mark the inner item `pub(crate)`. Keep implementations out of `mod.rs` for `definition_in_module_root`.
- Verify outside access via `reports::summary::summarize` fails with `E0603`.

**Regenerate** with `cargo run --quiet --package xtask --bin registry`. Append `-- --check` for drift. Missing `mod` declarations can hide entire features from `cargo clippy` and `cargo fmt --check`.

The [generator](../templates/rust/xtask/src/bin/registry.rs) lists directories: keep unrelated folders out of `features/`. Match its `rustfmt --edition <edition> --emit stdout` edition to the manifest.

## Ceiling

Compare `rustc -W help` and `clippy-driver -W help` with the [workspace ledger](../templates/rust/Cargo.toml). On toolchain updates, find `[workspace.lints.rust]` candidates:

```sh
rustc -W help | awk '$2 == "allow" && $1 !~ /^(missing-docs|unused-crate-dependencies)$/ { gsub("-", "_", $1); print $1 " = \"warn\"" }'
```

- **New rules:** diff, don't append. Check pinned stable Clippy for `unknown lint` on unstable rules.
- **Priority:** groups at `-1` let individual rules at `0` win. `lint_groups_priority` rejects ties. Use `warn` with `-D warnings` in gates so builds and tests still run while counting old warnings.
- **Limits:** distinguish `too_many_lines`, `too_many_arguments` and `cognitive_complexity`. Set `excessive-nesting-threshold` or `excessive_nesting` may stay silent.
- **Scope:** check [root](../templates/rust/clippy.toml) and [xtask](../templates/rust/xtask/clippy.toml) configs. Clippy uses the nearest; `xtask` doesn't inherit app bans.

`tests_outside_test_module` can flag `tests/*.rs`; `inline_modules` rejects `mod tests { ... }`. Use `#[cfg(test)] mod tests;` with `tests.rs`. For integration tests, put `#[cfg(test)] mod cases;` in `tests/<name>/main.rs` ([gate harness](../templates/rust/xtask/tests/gates/)).

## Known collisions

The [proof test](../templates/rust-collisions.test.ts) re-enables disabled lints on [spelling fixtures](../templates/fixtures/rust/collisions/) and checks diagnostics and ledger reasons. Don't claim these as collisions:

- `separated_literal_suffix` and `unseparated_literal_suffix` accept `let n: u32 = 1` or `show::<u32>(1)`. For `default_numeric_fallback`, type a meaningful binding: `const FOUND_EXIT: i32 = 1;`. Opposing fixes can leave `1u32` after `cargo clippy --fix`. Run `cargo fmt` and recheck both lints before accepting the edit.
- `dead_code_pub_in_binary` can accept functions called by the library's `#[cfg(test)]` tests. An integration test can use `use <dep> as _;` to link a crate for its side effects. That satisfies `unused_crate_dependencies`, but don't add a dummy import just to silence it. Review overlap with `cargo machete`.
- `mod_module_files` and `self_named_module_files` can accept `#[path = "edge/edge.rs"] mod edge;`. Use `#[path]` when the layout requires it, not just to appease both lints. Using `mod.rs` is a layout choice.
- `question_mark_used` silences `question_mark`. `single_call_fn` can flag deliberately hidden helpers. Seek approval.
- With comments banned, `missing_errors_doc`, `missing_panics_doc`, `missing_safety_doc` and `undocumented_unsafe_blocks` can forbid particular public signatures or unsafe blocks. Distinguish construct bans from mandatory crate documentation in [collision review](gates.md#the-ceiling).

## Boundaries

Run [ast-grep boundary rules](../templates/rust/boundaries.yml) at workspace root; `files` and `ignores` use relative paths. Scan members explicitly to exclude fixture crates. In larger workspaces, include `shared` in the primitives restriction and prefix owner paths with members, e.g. `server/src/client/scheduler/wait.rs`.

Matching every `use_declaration` and `scoped_identifier` reports `use crate::client::ledger;` three times. Match declarations or outermost scoped identifiers outside declarations. Test both `use` and fully qualified calls.

## Bans

Give each Clippy `disallowed-methods`, `disallowed-types` and `disallowed-macros` entry a `reason`. Diagnostics print it, sometimes at both type import and use.

Clippy can't scope lists by path. To allow a type in the [notes file owner](../templates/fixtures/rust/sample/src/client/notes_file/store.rs):

1. Use `#[expect(clippy::disallowed_types, reason = "...")]` on the statement that opens the resource inside the owner operation. Keep signatures and re-exports checked. Allow its path under `lint-levels-live-in-cargo-toml` in `boundaries.yml`.
2. Check unrelated APIs: the attribute covers **every** entry of that lint. `unfulfilled_lint_expectations` catches stale expectations.
3. For temporary [exceptions](../SPECIFICATION.md#exceptions-and-suppressions), use a YAML block list for `ignores`. Put reason, approval and `until YYYY-MM-DD` beside the exact path for `expiry.sh`.

Run Clippy with `--manifest-path` on the [ban fixture](../templates/rust/gates/fixtures/bans/Cargo.toml) to resolve workspace config. It denies all three lints. Share a [fixture workspace](../templates/rust/gates/fixtures/) and commit its lockfile; separate empty `[workspace]` tables can generate one per fixture.

## Comment check

Rust uses `line_comment` and `block_comment`, not `comment`, including `///`, `//!`, `/** */` and `/*! */`. The [kit rule](../templates/rust/no-comments.yml) matches `\bdoc\s*=` in `#[doc = "..."]`, `#![doc = "..."]` and `#[cfg_attr(all(), doc = "...")]`. [Inventory](gates.md#the-comment-check) app and `xtask` sources with this rule.

## Baseline

Fix compile and deny-level errors first. The [budget binary](../templates/rust/xtask/src/bin/budget.rs) counts only warnings from `cargo clippy --workspace --all-targets --message-format=json`.

1. `cargo run --quiet --package xtask --bin budget -- record`. Commit `budget.txt`, size and width entries in `size-limits.txt` and `justfile` edits together.
2. Check with `cargo run --quiet --package xtask --bin budget` (no verb). Match both `native-gates` scans and Clippy to `RAW_STEPS` and member paths in the binary.
3. At zero, review [cleanup precautions](gates.md#the-baseline), then run `cargo run --quiet --package xtask --bin budget -- finish`. Verify restored commands and removal of `serde_json` from `xtask/Cargo.toml`.

Warnings can repeat per target. Deduplicate by `message.code.code` and primary span filename, line and column before totaling by file and rule. Ast-grep `--json=stream` provides `file` and `ruleId`.

## Dead code

Inspect Clippy JSON for `dead_code`. [rustc](https://doc.rust-lang.org/rustc/lints/listing/warn-by-default.html#dead-code) checks unused, unexported items. Before removing unread fields, check for destructor side effects or blocked auto traits like `Send`.

## Mutation tool

For [Test value](gates.md#the-check-command), run `cargo install --locked cargo-mutants --version 27.1.0`.

- `cargo mutants -f 'src/features/billing/**/*.rs'` selects files. Bare folders can select nothing. `cargo mutants --in-diff <diff-file>` selects changed lines, not files.
- Check `mutants.out/missed.txt` for survivors (exit 2). Git-ignore `mutants.out/`.

## Check command

Use `just gates` or `just check`; Cargo's built-in `check` overrides aliases. The [justfile](../templates/rust/justfile) runs `cargo deny --offline check`. Refresh with `cargo deny fetch`.

Before migration upgrades, run `cargo deny check advisories`. Review advisories and fixes individually. Record maintainer-accepted IDs and reasons under `[advisories]` in [deny.toml](../templates/rust/deny.toml). `[licenses.private]` exempts unpublished workspace crates from third-party license checks.
