# Gates

The mechanics every dunstify step that builds or runs a check uses. The language reference names the tool for each.

## The ceiling

The **ceiling** is every stable lint group at error, every plugin that fits the stack, the type checker's strictest mode, and the formatter in check mode. It includes the groups whose own docs say to hand-pick from them, such as `restriction` in oxlint and clippy. Unfinished groups, such as nursery and preview, stay off as a group.

A rule goes off in one of two ways:

- A **collision** is two rules, or a rule and the formatter or compiler, that no spelling of a construct can satisfy together. Write each spelling, run the tools on them, and when every one fails a side, turn one side off yourself, or narrow it with the one option that ends the collision. A pair that only forbids the construct is a ban, so it goes to the user.
- Every other rule you want off goes to the user in one list, with what it flags here, whether its fix adds lines, and your pick. Pick off a rule whose fix only adds text that a type, a gate, the formatter or a file such as `LICENSE` already states, such as a copyright line in every file. It stays on until they answer, except a rule that step 5 turns off for one file to keep a value. Outside a collision, an option that narrows a rule and a setting that turns a rule off for some files are each a rule turned off, so they go in the same list.

The linter's config is the **ledger**. Each rule that is off carries a one-line reason beside it, which names the collision pair or the user's approval. The ledger starts with the size rules the language reference names. The file cap rule is set to 600 lines. The rules that cap a function's length or its statement count are off, with the reason "a standing choice". The rules for complexity, nesting depth and parameter count stay on.

Where the linter has no file cap, the check runs this **file cap command** on each source root, with the language's extension. It reads `size-limits.txt`, the file the width gate reads:

```sh
find <source root> -name '*.<ext>' -exec awk 'FILENAME == ARGV[1] { max[$1] = $2; next } FNR == 1 { cap = FILENAME in max ? max[FILENAME] : 600 } FNR == cap + 1 { print FILENAME " is over " cap " lines. Apply the folder rule."; bad = 1; nextfile } END { exit bad }' size-limits.txt {} +
```

An exception to the file cap exists only when the user grants it at the stop of step 2. It is a line in `size-limits.txt`, or the file's own setting in the ledger where the linter holds the cap, with the file's line count and the reason.

No linter ships these gates, so you build them:

- **Boundaries** reject every import the layout map does not allow, and every import from outside a module that reaches past its edge file, at any depth.
- **Bans** reject an API that takes judgment to use well, such as an effect hook, a raw timer or a transport call. Each ban names one **owner**, the single file or folder allowed to use the API, and its message names the function to call instead. A ban covers every spelling of its API, such as `Bun.env` for `process.env`, and its fixture uses each. Write that function in the owner before you add the ban. A ban holds inside its owner's runtime directory, so its message never points across a boundary.
- **The comment check** rejects every comment in a source file except a license header at the top of the file, a `#!` line on line 1 of a file and a `/// <reference` line. Doc comments and tool directives are comments too. Linter config files are exempt. Each `//` line is its own comment, so when you build the comment check, rewrite a license header of `//` lines as one block comment, which the rule passes whole.
- **Width** fails when a folder under the source root holds more than 20 entries, and its message names the folder rule. Copy [`scripts/width.sh`](../scripts/width.sh) into the repo, such as to `tools/width.sh`, and run it as `sh tools/width.sh size-limits.txt <source root>...`. It skips what git ignores, such as `__pycache__`, and fails with its usage when a root is missing. Commit `size-limits.txt` beside it. Each line raises the cap of one path, such as a folder of test data, and holds the path, its limit and the reason, split by spaces. A path with a space in it cannot be listed.
- **Registry drift** fails when a registry the map replaces differs from the reserved files it lists. A registry the map keeps has no such gate. Each noun that new product work adds, such as a route, a card or a command, has a reserved filename inside its feature, such as `features/<name>/route.tsx`. Where the stack discovers files in one line, such as `import.meta.glob`, no registry file exists and the gate is that import. Otherwise a generator in the project's language writes the registry from the reserved files, and the check runs it with `--check`, which exits 1 on any difference and names the reserved filename to add instead.
- **Expiry** fails when an exception passes its date. Every exception the user grants, a file over the cap or a rule turned off for one file, ends with `until <YYYY-MM-DD>`, at most 90 days out. Copy [`scripts/expiry.sh`](../scripts/expiry.sh) beside `width.sh` and run it as `sh tools/expiry.sh size-limits.txt <linter config>`. A collision and a rule the user turned off for the whole repo carry no date.
- **Markdown** fails on a `.md` file git tracks or would track outside the paths listed in `markdown-paths.txt`, one shell pattern per line, such as `README.md`, `AGENTS.md`, `CODING_STANDARDS.md` and `docs/adr/*`. Copy [`scripts/markdown.sh`](../scripts/markdown.sh) and run it as `sh tools/markdown.sh markdown-paths.txt`.

## The comment check

Build the comment check as an ast-grep rule, shaped like this one for TypeScript:

```yaml
id: no-comments
language: TypeScript
severity: error
message: Delete this comment. Say it with a name, a type, an assertion, a test or an issue. A choice that passes the ADR bar goes in an ADR, and a fact from outside the repository goes in the commit body.
rule:
   kind: comment
   not:
      any:
         - regex: '^///\s*<reference '
         - all:
              - regex: '^(//|/\*)[\s\S]*(Copyright|SPDX-License-Identifier)'
              - inside: { kind: program }
              - not: { follows: { not: { any: [kind: comment, kind: hash_bang_line] }, stopBy: end } }
```

`ast-grep scan --rule <file> <source root>` exits 1 on a match. The first exclusion lets a `/// <reference` line pass. The second lets a license header pass only at the top of the file. The language reference gives the `language` and the comment kinds.

## Messages and fixtures

Every message names the owner, the edge file, the folder rule or the function to use. Where the tool prints its own text, such as rustc's `E0603`, `CODING_STANDARDS.md` pairs that text with the fix. For each gate, write a fixture that breaks it and a test that expects the gate to fail on the fixture. Keep both, with the fixtures outside every path the check scans. Where a gate matches by path, the test copies the fixture into that path and removes it afterward.

## The baseline

Record a **baseline**, a committed count of the violations left, per file and rule, that may only fall. Use the tool's own baseline where the language reference names one. Where it names none and its kit ships no budget script, write one in the project's language:

- it reads the tool's JSON output and counts violations per file and rule;
- it fails when any count is above the committed one;
- it fails when a count is below the committed one, and tells the reader to commit the lower count.

The width gate's baseline is a line in `size-limits.txt` for each folder it fails today, with the folder's entry count and the reason `baseline`. The script fails when the folder grows past the count. It also fails when the folder shrinks, until you lower the count to match.

The baseline replaces suppression directives, which the comment check rejects. Count every existing comment in the baseline with the other violations, so it is burned down with them. Remove comments only through the **no-comments** skill, which moves what each one says to its destination.

## The test-value gate

The **test-value gate** is optional and runs only in CI, outside the check and outside the gates step 3 requires. It runs the language reference's mutation tool on the source files a PR changes. For each test the PR adds, it runs the tool again without that test, and fails when every mutant the full run killed is still killed. Measure its run time on the repo before it becomes a standard gate.

## The check command

Make one `check` command that runs the formatter in check mode, the linter, the type checker, the gates, the baseline and the tests. Add the **dead-code gate**, the language reference's dead-code tool at its strict setting, only where that setting reports no false positives. Add a CI job that runs the same command when the repo already has CI.
