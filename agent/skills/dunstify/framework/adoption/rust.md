# Rust

Use the [kit mapping](../SPECIFICATION.md#shipped-kit-mapping), [Rust template](../templates/rust/) and [notes CLI](../templates/fixtures/rust/sample/) together. Lint lists vary by toolchain. The examples use the [pinned compiler](../templates/rust/rust-toolchain.toml), the tools in the [justfile](../templates/rust/justfile), just 1.59.0 and cargo-mutants 27.1.0.

## Kit

Follow the [installation and migration sequence](gates.md#the-gates). For a migration, format separately with `cargo +1.99.1 fmt --all`. Run `bun /path/to/dunst/scripts/kit.ts rust /path/to/repo`. The installer keeps existing manifests rather than merging them.

- Fold the kit's workspace members and both lint tables into the [workspace manifest](../templates/rust/Cargo.toml). In each member set `workspace = true` under `[lints]`. Include `xtask` in Dockerfiles and other build steps that enumerate members.
- Map the [sample fills](../templates/fixtures/rust/sample-fills.json) to the real crate, features and file owner. Match the owner module path in `boundaries.yml` to the functions named in `clippy.toml`. Check the non-placeholder messages for settings, clocks, scheduling and subprocesses against actual client functions too.
- Review `question_mark_used`, `single_call_fn` and `unused_crate_dependencies` with maintainers. The kit's `xtask` assumes the three approvals in its ledger; adapt the code if keeping any of these rules enabled.
- Run `just tools` from the workspace root. It installs pinned tools with `cargo install --locked` and fetches the advisory database. On a new, clean project, the [budget finish command](#baseline) removes the unused migration binary and its `serde_json` dependency.

## Source root and edge file

In a multi-runtime Cargo workspace, make each runtime a binary-only crate and `shared` a library dependency of each. A binary target alone supplies no importable library; attempts to import it from another runtime can fail with `E0432`. Keep contract declarations in `shared/src/lib.rs` as `pub mod` rather than `pub use` under Clippy's `pub_use` rule.

Within the crate, layer roots declare children with `pub(crate) mod`. Inside a feature or client, use plain `mod summary;` and `pub(crate) use summary::summarize;` in `mod.rs`, and `pub(crate)` on the item in the inner module. An external reference through the private module (`reports::summary::summarize`) then fails with `E0603`. `definition_in_module_root` encourages keeping implementations out of `mod.rs`. See the [notes edge](../templates/fixtures/rust/sample/src/features/notes/mod.rs).

A new feature folder with no `mod` declaration can pass both `cargo clippy` and `cargo fmt --check`: neither read it. The [registry generator](../templates/rust/xtask/src/bin/registry.rs) enumerates directories, not just files, so keep unrelated directories out of `features/`. It pipes declarations through `rustfmt --edition <edition> --emit stdout`; update the edition with the manifest. Run `cargo run --quiet --package xtask --bin registry` to regenerate and append `-- --check` to test for drift.

## Ceiling

Compare `rustc -W help` and `clippy-driver -W help` against the [workspace ledger](../templates/rust/Cargo.toml). To find candidate additions to `[workspace.lints.rust]` on a toolchain update:

```sh
rustc -W help | awk '$2 == "allow" && $1 !~ /^(missing-docs|unused-crate-dependencies)$/ { gsub("-", "_", $1); print $1 " = \"warn\"" }'
```

Diff the output rather than appending it. It can include unstable lints; check `unknown lint` diagnostics with the pinned stable Clippy. Keep lint groups at priority `-1` so individual settings at the default `0` win. `lint_groups_priority` rejects a tie. The kit uses `warn` plus `-D warnings` in the raw gate, allowing builds and tests to run while old warnings are being counted.

`too_many_lines` is the relevant length rule. Review `too_many_arguments` and `cognitive_complexity` separately. `excessive_nesting` can stay silent until `excessive-nesting-threshold` is set; check both the [root config](../templates/rust/clippy.toml) and [xtask config](../templates/rust/xtask/clippy.toml). Clippy uses the nearest config, so `xtask` does not inherit the app's API bans.

`tests_outside_test_module` can fire even in `tests/*.rs`, while `inline_modules` rejects an inline `mod tests { ... }`. Use `#[cfg(test)] mod tests;` with a separate `tests.rs`. For integration tests, use `tests/<name>/main.rs` declaring `#[cfg(test)] mod cases;`, as in the [gate harness](../templates/rust/xtask/tests/gates/).

## Known collisions

Inspect the [spelling fixtures](../templates/fixtures/rust/collisions/) and [proof test](../templates/rust-collisions.test.ts). The test re-enables the disabled lint and checks both the diagnoses and the ledger reasons. These nearby cases are **not** proofs of a collision:

- `separated_literal_suffix` and `unseparated_literal_suffix` both accept `let n: u32 = 1` or `show::<u32>(1)`. For `default_numeric_fallback`, give a meaningful binding an explicit type, such as `const FOUND_EXIT: i32 = 1;`. `cargo clippy --fix` can leave `1u32` alone because the suffix fixes undo one another. Run `cargo fmt` afterward and review the rest manually.
- `dead_code_pub_in_binary` can accept a function called by the library's own `#[cfg(test)]` tests. `unused_crate_dependencies` can be satisfied in an integration test by `use <dep> as _;`. The latter's overlap with `cargo machete` is a reason for review, not a collision.
- `mod_module_files` and `self_named_module_files` can both accept `#[path = "edge/edge.rs"] mod edge;`. The kit's preference for `mod.rs` is a layout choice.
- Clippy silences `question_mark` while `question_mark_used` is on. `single_call_fn` can flag helpers deliberately hidden behind an interface. These are approval questions.
- With the comment gate, `missing_errors_doc`, `missing_panics_doc`, `missing_safety_doc` and `undocumented_unsafe_blocks` can prohibit specific public signatures or unsafe blocks. A restriction on a construct is not the same as a requirement to document every crate. See [collision review](gates.md#the-ceiling).

## Boundaries

Run [ast-grep boundary rules](../templates/rust/boundaries.yml) from the workspace root: `files` and `ignores` match relative paths. Scan the member directories explicitly so fixture crates stay outside the scan. In a larger workspace, include `shared` in the primitives restriction and use member-relative owner paths such as `server/src/client/scheduler/wait.rs`.

A rule matching every `use_declaration` and `scoped_identifier` reports `use crate::client::ledger;` three times. Match the declaration or the outermost scoped identifier outside a declaration. Exercise both `use` imports and fully qualified calls when extending the checks.

## Bans

Clippy's `disallowed-methods`, `disallowed-types` and `disallowed-macros` include the configured `reason` in the diagnostic. A disallowed type can be reported both at its import and at each use. Clippy has no path scope for those lists. The [notes file owner](../templates/fixtures/rust/sample/src/client/notes_file/store.rs) uses `#![expect(clippy::disallowed_types, reason = "...")]`; its path is allowed under `lint-levels-live-in-cargo-toml` in `boundaries.yml`.

`unfulfilled_lint_expectations` catches a stale expectation after the owner stops using the API. The attribute covers **every** entry of that lint, so isolate the owner in one file and check for access to unrelated APIs. For a temporary [exception](../SPECIFICATION.md#exceptions-and-suppressions), keep `ignores` as a YAML block list so a reason, approval and `until YYYY-MM-DD` fit beside the exact path where `expiry.sh` reads them.

The [ban fixture](../templates/rust/gates/fixtures/bans/Cargo.toml) denies all three lints. Run Clippy on its manifest with `--manifest-path` so it resolves the workspace's Clippy config. Share a [fixture workspace](../templates/rust/gates/fixtures/) and commit its lockfile; separate empty `[workspace]` tables can cause each fixture crate to write a lockfile on its first run.

## Comment check

Rust's AST uses `line_comment` and `block_comment`, not `comment`. These also cover `///`, `//!`, `/** */` and `/*! */`. For `#[doc = "..."]`, `#![doc = "..."]` and `#[cfg_attr(all(), doc = "...")]`, the [kit rule](../templates/rust/no-comments.yml) checks attributes for `\bdoc\s*=`. Use the [inventory command](gates.md#the-comment-check) with this rule and scan app and `xtask` sources.

## Baseline

The [budget binary](../templates/rust/xtask/src/bin/budget.rs) reads `cargo clippy --workspace --all-targets --message-format=json`. Fix compile errors and deny-level errors first: the baseline only counts warnings. One warning may appear per target. To avoid double counting, key it by `message.code.code` and the primary span's filename, line and column, then total by file and rule. Ast-grep supplies `file` and `ruleId` through `--json=stream`.

- Record with `cargo run --quiet --package xtask --bin budget -- record`. Commit `budget.txt`, the size and width entries in `size-limits.txt` and the `justfile` change together.
- Check with `cargo run --quiet --package xtask --bin budget` (no verb). Keep both scans and the Clippy command synchronized with `RAW_STEPS` and member paths in the binary.
- At zero, review the [cleanup precautions](gates.md#the-baseline), then run `cargo run --quiet --package xtask --bin budget -- finish`. Review the restored commands and the removal of `serde_json` from `xtask/Cargo.toml`.

## Dead code

Inspect `dead_code` rows in the Clippy JSON. The [rustc documentation](https://doc.rust-lang.org/rustc/lints/listing/warn-by-default.html#dead-code) limits the lint to unused, unexported items and warns that removing unread fields can change behavior. Check for a destructor with side effects or a field that prevents an auto trait such as `Send` before deleting it.

## Mutation tool

For [Test value](gates.md#the-check-command), install `cargo install --locked cargo-mutants --version 27.1.0`. Use `cargo mutants -f 'src/features/billing/**/*.rs'`; a bare folder can select no mutants. `cargo mutants --in-diff <diff-file>` narrows the run to changed lines rather than whole changed files. Survivors appear in `mutants.out/missed.txt` and cause exit 2. Ignore `mutants.out/` in Git.

## Check command

Use `just gates` or `just check`. Cargo ignores an alias named `check` because its built-in command wins. The [justfile](../templates/rust/justfile) runs `cargo deny --offline check`; refresh the database with `cargo deny fetch`. For a migration, run `cargo deny check advisories` before upgrading dependencies. Review each advisory and the upgrade that clears it separately. If maintainers accept an advisory, record the ID and reason under `[advisories]` in [deny.toml](../templates/rust/deny.toml). The `[licenses.private]` setting there keeps unpublished workspace crates out of the third-party license checks.
