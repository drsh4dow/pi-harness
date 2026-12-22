# Adopting the gates

## The gates

Choose [TypeScript](typescript.md), [Python](python.md) or [Rust](rust.md). The [kit mapping](../SPECIFICATION.md#shipped-kit-mapping) lists tools and files per [gate](../SPECIFICATION.md#core-and-optional-gates). For [another language](other.md), start with a small real project.

1. **Before installing**, compare project and kit commands on real source. Map [workspace projects](turbo.md#map-the-work) and verify file, plugin and runtime coverage: import checks can pass on zero modules.
2. **Before migrating**, [pin observable outputs](pins.md). Format separately with the kit's pinned formatter and commit before structural edits.
3. **Apply a kit in a clean worktree.** Set `$DUNST` to the absolute path of a standalone snapshot or installed Dunstify skill's `framework/`. Run [`kit.ts`](../scripts/kit.ts) with `python`, `rust` or `typescript`, e.g. `bun "$DUNST/scripts/kit.ts" python /path/to/repo`.
4. **Review every `kept` line.** Regenerate kept registries; merge other kept files by hand, including `node_modules/` and `.turbo/` and `.dunst/` in `.gitignore`. Fill placeholders and run gate tests to catch omissions.
5. **Build one working example** per recurring layout noun before moving the rest. Track existing violations in a [baseline](#the-baseline).

## The ceiling

Compare installed rules with **resolved** source and test settings. Presets can skip extensions, override tests or omit plugin rules. Review old exclusions against the [ledger](../SPECIFICATION.md#lint-ceiling-and-ledger). Enable each candidate rule and count findings.

- **Collision:** minimize the case. Test every valid spelling, including formatter output, with both rules on. Even an awkward spelling that passes disproves a collision. It needn't become the recommended fix. If no spelling passes, narrow one option if sufficient. Commit the proof with the ledger change and rerun on upgrades. See [TypeScript collision tests](../templates/collisions.test.ts).
- **Ban:** two rules forbidding a construct don't justify disabling either.
- **Redundancy:** even if a type, tool or `LICENSE` duplicates a rule, get explicit approval to disable it.

Prefer a clear fix that passes. If the only fix obscures intent, show the code and diagnostic. Keep the rule enabled and seek explicit approval for the narrowest ledger change. Review narrowings and path overrides like disabled rules. Kit approvals don't transfer.

## Portable scripts

Run from the target's Git root. Example with a TypeScript ledger and one source root:

```sh
sh tools/file-size.sh size-limits.txt
sh tools/width.sh size-limits.txt src
sh tools/expiry.sh size-limits.txt oxlint.config.ts
sh tools/markdown.sh markdown-paths.txt
```

- [File size](../scripts/file-size.sh) scans the repository unless paths follow the limits file. Mark generated files `linguist-generated` in `.gitattributes`.
- [Width](../scripts/width.sh) takes one or more source roots as separate arguments. See [limits format](../SPECIFICATION.md#bounded-context) and [grouping wide folders](SHALLOW-SIGNALS.md).
- [Expiry](../scripts/expiry.sh) reads `until YYYY-MM-DD`. Pass **every** [exception](../SPECIFICATION.md#exceptions-and-suppressions) config. Review reasons, approvals and dates: missing dates escape detection.
- [Markdown](../scripts/markdown.sh) reads one shell pattern per line. In subfolders, relative `git ls-files` output can skip files and misapply patterns.

## The comment check

Before installing, inventory comments with the intended ast-grep rule: [TypeScript and TSX](../templates/typescript/rules/no-comments.yml), [Python](../templates/python/rules/no-comments.yml) or [Rust](../templates/rust/no-comments.yml). `ast-grep scan --rule <rule-file> --report-style short <source-root>` lists matches and exits 1 if found.

Check docs, suppressions and shebangs against [subtraction policy](../SPECIFICATION.md#subtraction). Consecutive `//` lines may parse separately. Preserve legal text when converting licenses to one block comment. Test a real header both first and after code.

## Messages and fixtures

Assert the [expected diagnostic](../SPECIFICATION.md#gate-diagnostics-and-self-tests). Unrelated compile failures can also exit nonzero.

- **Bans:** test [each API](../SPECIFICATION.md#bans) in its replacement's runtime: direct calls, aliases, alternate imports, globals and properties. Owners may use their own API but not another's.
- **Paths:** copy fixtures into scanned paths in a disposable checkout; clean up afterward. Include type-only imports and imports past nested edges.
- **Registries:** add a reserved file. Verify drift, regenerate, then check a second run changes nothing.

## The baseline

Prefer native baselines. Count remaining findings, including comments, by path and rule across all files, not just the diff.

Follow the [baseline lifecycle](../SPECIFICATION.md#adoption-mechanisms) for [TypeScript](typescript.md#baseline), [Python](python.md#baseline) or [Rust](rust.md#baseline):

1. **Record** measured counts, without headroom. Use `path count baseline` in `size-limits.txt` for size and width. Budget scripts replace literal command sequences: match the task runner exactly and commit its edits with generated files.
2. **Check** for increases and unrecorded decreases. Record lower counts; remove entries now within limits. On moves, rename baseline keys and both import endpoints together.
3. **Finish at zero.** Compare pins and review cleanup **before** `finish`: kits delete **all of `pins/`** and their budget script. Run the full check with original gates restored.

## The check command

Use the [verified workspace commands](turbo.md#run-from-the-git-root). Run local gates cheapest first, then project tests including gate fixtures. Separate slow optional CI jobs. For browser apps, see [UI properties](ui.md#ui-properties).

For [Test value](../SPECIFICATION.md#testing), mutate changed source files. Repeat without each new test in turn, using identical mutants. Compare killed IDs, not scores or exit codes. No lost kills means the test caught no otherwise missed mutant. Measure runtime before requiring the job.
