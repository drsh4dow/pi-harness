# Rust

Checked on stable Rust 1.99.1 with clippy 0.1.99 and rustfmt 1.10.0, cargo-deny 0.20.2, cargo-machete 0.9.2, cargo-mutants 27.1.0, ast-grep 0.51.3 and just 1.59.0, and the size rules and the edge-file rule on nightly 1.101 with clippy 0.1.101. The kit was checked on the same stable versions with serde_json 1.0.154. Lint lists differ by toolchain, so run every command here on the toolchain the repo pins.

## Kit

The kit in [`templates/rust/`](../templates/rust/) holds every config and gate of a one-runtime Rust repo, at the versions above. Copy it, fill in the repo's values, and author nothing it already holds:

```sh
bun <this skill>/scripts/kit.ts rust <repo>
cd <repo> && just tools && just check
```

`kit.ts` copies each kit file, and this skill's `file-size.sh`, `width.sh`, `expiry.sh` and `markdown.sh` into `tools/`. A file the repo already has stays, and the script prints `kept <path>` with the kit's path, so fold that one in by hand. A kept `Cargo.toml` takes the kit's `[workspace]` members, both `[workspace.lints]` tables and `[lints] workspace = true` in every member. A kept `src/features/mod.rs` needs no folding, since the registry generator writes it. A second run changes nothing.

The kit holds:

- `Cargo.toml`, the app package and the workspace of `.` and `xtask`, with the ceiling and its ledger. Its rustc table holds the 54 stable allow-by-default lints of 1.99.1.
- `rust-toolchain.toml`, which pins rustc, clippy and rustfmt, and the `tools` recipe of the `justfile`, which pins ast-grep, cargo-deny and cargo-machete through `cargo install --locked` and fetches the advisory database with `cargo deny fetch`.
- `clippy.toml` with the nesting threshold and the bans, and `xtask/clippy.toml` with the threshold alone. Clippy reads the `clippy.toml` nearest each member's manifest, so xtask runs commands and writes files under no ban.
- `deny.toml`, `boundaries.yml`, `no-comments.yml`, `size-limits.txt` and `markdown-paths.txt`.
- The `justfile`, whose `check` recipe runs `gates` and then `cargo test --workspace`.
- `src/main.rs` and a `mod.rs` for `features/`, `client/` and `primitives/`. `src/features/mod.rs` is the registry.
- `xtask/src/bin/registry.rs`, the registry generator, and `xtask/src/bin/budget.rs`, the budget script.
- `xtask/tests/gates/`, which fails each gate of [`gates.md`](gates.md) on its fixture and expects its message. Its fixtures sit in `gates/fixtures/`, outside every scanned path. The fixtures of the compiler gates are crates of one Cargo workspace there, whose committed `Cargo.lock` keeps a run from writing into the repo.
- `AGENTS.md`, and `CODING_STANDARDS.md` with the layout map and a gate table that pairs each tool's own text, such as rustfmt's `Diff in` or rustc's `E0603`, with its fix.

The ledger turns off the lints that [`Ceiling`](#ceiling) lists, each with its reason, and ships three approvals off, `question_mark_used`, `single_call_fn` and `unused_crate_dependencies`, which [`Known collisions`](#known-collisions) sends to the user. The kit's xtask needs all three off, so a run that keeps one on rewrites `xtask/` to pass it. Write into each approval's reason the item of `design.md` that approves it.

The kit marks each value `design.md` decides with a `<fill-…>` placeholder. Replace each one with the repo's own. The gate test fails while one is left, naming its file and line. The values sit in these files:

- `Cargo.toml` takes `<fill-crate-name>`.
- `clippy.toml` names the owner of file I/O as `<fill-store-owner>` and its functions as `<fill-store-functions>`. `boundaries.yml` lists that owner's file, `src/client/<fill-store-owner>/<fill-store-module>.rs`, under `ignores`. The other bans name `client::config::get`, `client::clock::now`, `client::scheduler::wait` and `client/`. Rename each to the owner the map names.
- `AGENTS.md` and `CODING_STANDARDS.md` take `<fill-repo-name>`, `<fill-features>`, `<fill-store-owner>`, `<fill-store-file>`, `<fill-store-function>` and every other row of the layout map. Keep the gate table.
- `markdown-paths.txt` and `size-limits.txt` take the paths the repo adds and the exceptions the user grants.

An owner's file starts with `#![expect(clippy::disallowed_types, reason = "...")]` and has its line under `ignores`, as the sample's `src/client/notes_file/store.rs` in [`templates/fixtures/rust/sample/`](../templates/fixtures/rust/sample/) does.

In Create, the base builder runs `cargo run --quiet --package xtask --bin budget -- finish`, which deletes the budget script and its `serde_json` dependency, since a new repo has no baseline. In Migrate, the baseline builder runs `cargo +1.99.1 fmt --all` and commits that alone before it runs `kit.ts`. Migrate step 1's Lint ceiling gate scout counts this kit's rules before the stop, and the budget script's `record` writes the counts at step 3.

## Source root and edge file

The source root is the crate's `src/`. With two runtimes, make a Cargo workspace. Each runtime directory is a binary crate at the workspace root, and `shared` is a library crate both depend on. A binary crate cannot be a dependency, so an import between runtimes fails with `E0432`. In `shared/src/lib.rs`, declare each contract with `pub mod`, since clippy `pub_use` rejects `pub use`. Inside a crate, `features/`, `client/` and `primitives/` are modules, and each folder's `mod.rs` is its edge file. Their own `mod.rs` files declare each child with `pub(crate) mod`. Every folder below them, at any depth, declares its inner modules with plain `mod summary;` and re-exports with `pub(crate) use summary::summarize;`. Mark items in inner files `pub(crate)`. A plain `mod` is private to its parent, so another feature reaching `reports::summary::summarize`, or a sibling reaching `summary::totals::sum`, fails with `E0603`. clippy `definition_in_module_root` keeps every `mod.rs` down to `mod` lines and re-exports.

No Rust tool discovers files, so `src/features/mod.rs` is a registry. A folder under `features/` with no `mod` line still passes `cargo clippy -- -D warnings` and `cargo fmt --check`, since neither reads it. Write the registry generator as a binary in the `xtask` crate. It writes one `pub(crate) mod` line per folder under `features/` and pipes the text through `rustfmt --edition <edition> --emit stdout`, which reads stdin and sorts `mod` lines as `cargo fmt --check` expects, so `--check` compares formatted text.

## Ceiling

List the rules from the installed tools with `rustc -W help` and `clippy-driver -W help`. Put the lints in the workspace root `Cargo.toml`, and give every member `[lints]` with `workspace = true`:

```toml
[workspace.lints.rust]
missing_docs = "allow" # collides with the comment check
unused_crate_dependencies = "allow" # approved: cargo machete holds unused dependencies

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
pedantic = { level = "warn", priority = -1 }
cargo = { level = "warn", priority = -1 }
restriction = { level = "warn", priority = -1 }
blanket_clippy_restriction_lints = "allow" # collides with the restriction group
implicit_return = "allow" # collides with needless_return
missing_docs_in_private_items = "allow" # collides with the comment check
mod_module_files = "allow" # a standing choice, mod.rs is the edge file
pattern_type_mismatch = "allow" # collides with ref_patterns
pub_with_shorthand = "allow" # collides with pub_without_shorthand and unreachable_pub
semicolon_outside_block = "allow" # collides with semicolon_inside_block and semicolon_if_nothing_returned
too_many_lines = "allow" # a standing choice
question_mark_used = "allow" # approved: ? is how Rust returns an error
single_call_fn = "allow" # approved: flags every helper a module keeps behind its interface
```

Set every level to `warn`. The check turns warnings into errors with `-D warnings`, while `cargo build`, `cargo test` and a release image still pass on a baselined violation. Keep groups at priority -1 so a single-lint line at the default 0 overrides them, since clippy `lint_groups_priority` rejects a tie. Leaving `nursery` out keeps it at allow. Append rustc's allow-by-default lints to `[workspace.lints.rust]` with this command, then delete each line `cargo clippy` reports as `unknown lint`, since the list includes unstable lints:

```sh
rustc -W help | awk '$2 == "allow" && $1 !~ /^(missing-docs|unused-crate-dependencies)$/ { gsub("-", "_", $1); print $1 " = \"warn\"" }'
```

`tests_outside_test_module` fires in `tests/*.rs` too, and `inline_modules` rejects `mod tests { }`. So tests sit in a file module declared `#[cfg(test)] mod tests;`, and an integration test is `tests/<name>/main.rs` holding `#[cfg(test)] mod cases;`, as the kit's `xtask/tests/gates/` does.

No lint caps a file's lines or a function's statements, so `too_many_lines` is the only size rule off. `too_many_arguments` in `all` and `cognitive_complexity` in `restriction` stay on at their defaults, 7 and 25. `excessive_nesting` in `all` stays silent until the root `clippy.toml` sets `excessive-nesting-threshold = 5`, which rejects the fifth block nested in a function body. The File size gate of [`gates.md`](gates.md#the-gates) holds a file's size, so the check runs `sh tools/file-size.sh size-limits.txt`.

## Known collisions

Each `collides with` line above is proven. Its folder `templates/fixtures/rust/collisions/<off>--<kept…>/` holds one subfolder per spelling of the construct. `templates/rust-collisions.test.ts` sets the off lint to `warn` and fails unless every spelling fails a side and the reason names each kept side. A new collision lands as its folder and its ledger line together. The doc spellings include `#[cfg_attr(all(), doc = "...")]`, which the comment check rejects.

These pairs are no collision:

- `separated_literal_suffix` and `unseparated_literal_suffix` both pass `let n: u32 = 1` and `show::<u32>(1)`, so both stay on and a suffix is a ban for the user's list. `default_numeric_fallback` rejects `code > 1`, so type the literal through a binding or a `const`, such as `const FOUND_EXIT: i32 = 1;`.
- `dead_code_pub_in_binary` passes a `pub fn` its own library's `#[cfg(test)]` test calls, so it stays on.
- `unused_crate_dependencies` passes a `tests/x.rs` that starts with `use <dep> as _;`. `cargo machete` holds the same gate, so the kit ships it off as an approval.
- `mod_module_files` and `self_named_module_files` both pass `#[path = "edge/edge.rs"] mod edge;`. The kit keeps `mod_module_files` off as a standing choice, since `mod.rs` is the edge file.

`question_mark_used` and `question_mark` look like a pair, but clippy silences `question_mark` while `question_mark_used` is on, so `question_mark_used` goes to the user's list. rustc `missing_docs` wants a doc comment on every crate, which the comment check rejects. With the comment check, clippy `missing_errors_doc`, `missing_panics_doc` and `missing_safety_doc` forbid a public function that returns `Result`, can panic or is `unsafe`, and `undocumented_unsafe_blocks` forbids an `unsafe` block. Those four are bans, so they go to the user's list. `single_call_fn` flags every helper a module keeps behind its interface, so it goes to the user's list too.

Clippy's `--fix` and `cargo fmt` converge on the ceiling, as the `fix-then-format` folder proves. A mover may run `cargo clippy --fix` and then `cargo fmt` before it fixes the rest by hand. `--fix` leaves a suffixed literal such as `1u32` as it is, since the two suffix lints undo each other's fix.

## Boundaries

Cargo enforces the runtime boundary, and visibility enforces each module's edge file at every depth. The kit's `boundaries.yml` holds the rest: `primitives-import-nothing-from-the-app`, `client-imports-no-feature`, `inner-modules-stay-private` and `lint-levels-live-in-cargo-toml`. Run every ast-grep rule from the workspace root, since `files` and `ignores` match paths relative to the working directory, and scan the member folders by name, so the gate fixtures stay out of the scan.

The two import rules match a `use` declaration, or a `scoped_identifier` inside neither a `use` nor another `scoped_identifier`, so each import reports once. A rule of `any: [kind: use_declaration, kind: scoped_identifier]` reports `use crate::client::ledger;` three times, once for the `use` and once per nested path. For several runtimes, add `shared` to the regex of `primitives-import-nothing-from-the-app`, and list each owner under `ignores` by its member path, such as `server/src/client/scheduler.rs`.

## Bans

Put the bans in `clippy.toml` at the workspace root, which clippy applies to every member without a `clippy.toml` of its own. Each `reason` prints as a note under its violation. The kit bans these spellings of six APIs: the environment, as `std::env::var`, `var_os`, `vars` and `vars_os`; file I/O, as the types `std::fs::File` and `std::fs::OpenOptions` and the functions `std::fs::read`, `read_to_string` and `write`; `std::process::Command::new`; sleep, as `std::thread::sleep` and `sleep_ms`; the wall clock, as `std::time::SystemTime::now` and `SystemTime::elapsed`; and `std::thread_local`. A disallowed type is reported at its `use` line as well as at each use.

Clippy config has no path scope. Exempt the owner with `#![expect(clippy::disallowed_methods, reason = "client::scheduler owns std::thread::sleep")]` at the top of its file, and list that file under `ignores` in `lint-levels-live-in-cargo-toml`. The check fails with `unfulfilled_lint_expectations` once the owner stops calling the API. The attribute exempts the file from every entry of that lint, so give each owner its own file. A rule off for one file is the same attribute and `ignores` entry. Write `ignores` as a block list with the exception's reason and date as a YAML comment on its line, such as `- server/src/report.rs # the user's approval, until 2027-03-01`, which ast-grep still honors and `expiry.sh` reads. A ban's fixture is a crate of the `gates/fixtures/` workspace, with `disallowed_methods`, `disallowed_types` and `disallowed_macros` at `"deny"` under `[lints.clippy]`. Clippy finds the root `clippy.toml` from there, and the gate test runs `cargo clippy --manifest-path` on it. Commit that workspace's `Cargo.lock`, since a fixture crate with its own empty `[workspace]` table writes a `Cargo.lock` into the repo on its first run.

## Comment check

The kinds are `line_comment` and `block_comment`, and `kind: comment` fails to parse. The two kinds cover the doc comments `///`, `//!`, `/** */` and `/*! */` too. A `#[doc = "..."]` or `#![doc = "..."]` attribute is a doc comment written as an attribute, and so is `#[cfg_attr(all(), doc = "...")]`. The rule rejects every attribute that matches `\bdoc\s*=`. Rust tools take other directives as attributes, so the only exclusion is the license header at the top of the file. Each `//` line is its own comment, so a license header written in `//` lines keeps only its Copyright and SPDX lines. The kit's `no-comments.yml` holds the rule.

A comment classifier runs before the kit is in the repo, so it lists its module's comments with the kit's rule from this skill, one `file:line:column` line each:

```sh
bunx --package @ast-grep/cli@0.51.3 ast-grep scan --rule <this skill>/templates/rust/no-comments.yml --report-style short <module>
```

## Baseline

Clippy, rustc and ast-grep have no baseline, so the kit's `xtask/src/bin/budget.rs` holds it. The xtask crate sits under the ceiling like any member, so add it to every build file that lists the members, such as a Dockerfile. The script reads `cargo clippy --workspace --all-targets --message-format=json`, where every lint arrives as a warning and the exit code is 0. It fails on any message at `error` level, which is a compile error or a rustc lint that denies by default, so fix those first. It counts each `warning` once per `message.code.code` and per `file_name`, line and column of the span with `is_primary`, since `--all-targets` reports a lint once per target. It counts each match of `boundaries.yml` and `no-comments.yml` by `file` and `ruleId` from `ast-grep scan --json=stream` on the member folders. Each verb reads the tools' own output, so a rerun after a crash converges:

- `cargo run --quiet --package xtask --bin budget -- record` writes those counts to `budget.txt` per file and rule, and a `baseline` line in `size-limits.txt` for each file over the size cap and each folder over 20 entries. It swaps the two scans and the clippy step of the `gates` recipe for the budget step. Once `budget.txt` exists, `record` writes only lower counts: it exits 1 and writes nothing while any count is above the baseline, and names each one.
- `cargo run --quiet --package xtask --bin budget`, the budget step, fails on a count above the baseline. It also fails on a count below it, so you run `record` and commit the lower count.
- `cargo run --quiet --package xtask --bin budget -- finish` is the finish command. It exits 1 while any count is left. Then it restores the raw steps in `gates`, drops `serde_json` from `xtask/Cargo.toml`, and deletes `budget.txt`, the [pins](pins.md) in `pins/` and itself.

## Dead code

The Dead code gate is rustc's `dead_code` lint, which the ceiling already holds. It is on at `warn` by default, and `-D warnings` in the check makes it fail. Its [docs](https://doc.rust-lang.org/rustc/lints/listing/warn-by-default.html#dead-code) say "The `dead_code` lint detects unused, unexported items." A gate scout counts its `dead_code` rows from the clippy JSON the budget script reads. The same page names one deletion that changes behavior: "Removing fields that are only used for side-effects and never read will result in behavioral changes." That is a field whose value acts when it is dropped, or whose type withholds an auto trait such as `Send` from its struct. List each one as a kept value for the stop.

## Mutation tool

The optional Test value gate runs cargo-mutants in CI, outside the check. Install it with `cargo install --locked cargo-mutants`. `cargo mutants -f 'server/src/features/billing/**/*.rs'` runs the mutants of one module. The glob needs `.rs`, since `-f server/src/features/billing` finds no mutant. `cargo mutants --in-diff <diff file>` runs only the mutants on lines a `git diff` changed. Each run lists the survivors in `mutants.out/missed.txt` and exits 2 when one survives. Add `mutants.out/` to `.gitignore`.

## Check command

Cargo ignores an alias named `check`, because the built-in command wins, so the kit's `justfile` holds the check, `just check`, and the gates command, `just gates`. `gates` runs, cheapest first, `sh tools/width.sh size-limits.txt` on each member's `src`, `sh tools/file-size.sh size-limits.txt`, `sh tools/expiry.sh size-limits.txt boundaries.yml`, `sh tools/markdown.sh markdown-paths.txt`, `cargo fmt --all --check`, `cargo machete`, `cargo deny --offline check`, the registry generator with `--check`, `ast-grep scan --rule boundaries.yml` and `ast-grep scan --rule no-comments.yml` on the member folders, and `cargo clippy --workspace --all-targets -- -D warnings`. Keep those last three as the kit ships them, since `record` swaps them for the budget step and `finish` swaps them back. `check` runs `gates` and then `cargo test --workspace`. `cargo fmt --check` and `cargo machete` exit 1 on a diff or an unused dependency. `cargo deny --offline check` reads the advisory database `just tools` fetched, so run `cargo deny fetch` to refresh it. It rejects the workspace's own crates under licenses until `deny.toml` sets `ignore = true` under `[licenses.private]`.

In a legacy repo, the root runs `cargo deny check advisories` at the survey of [`migrate.md`](../migrate.md), and the stop lists each advisory it reports with the upgrade that clears it. Upgrade only what the user approves. Each advisory the user accepts goes in `deny.toml` as `ignore = [{ id = "RUSTSEC-2026-0009", reason = "..." }]` under `[advisories]`, with the user's reason.
