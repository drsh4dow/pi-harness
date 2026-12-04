# Gates

The gates of a dunst repo and the mechanics of each, for every role that scouts, builds or runs one. The language reference names the tool for each.

## The gates

| Gate           | Fails when                                                                                                                 | Holds                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Format         | A file differs from the formatter's output                                                                                 | One fast check           |
| Lint ceiling   | Any stable lint rule fails. Every group is at error, and a rule is off only with a reason in the ledger                    | Gates, not prose         |
| Types          | The type checker's strictest mode fails, where the language has one                                                        | Quality                  |
| Boundaries     | An import the layout map does not allow, or one that reaches past an edge file                                             | Dunst rule 2             |
| Bans           | A nuanced API is used outside its one owner. The message names the function to call                                        | Dunst rules 1 and 3      |
| Comments       | A source file holds a comment, bar a license header and tool-required lines                                                | Subtract                 |
| File size      | A file is over 5,000 tokens (bytes divided by 4). Lockfiles and generated files are skipped. The message says how to split | Less context per read    |
| Width          | A folder holds more than 20 entries                                                                                        | Less context per listing |
| Reserved files | A registry differs from the reserved files that should generate it                                                         | Dunst rule 4             |
| Expiry         | An exception is past its date                                                                                              | Dunst rule 5             |
| Markdown       | A tracked `.md` file sits outside the listed paths                                                                         | Subtract                 |
| Tests          | A test fails                                                                                                               | Behavior holds           |

Seven gates depend on the stack, so a gate scout proves the tool of each where no kit covers it: Format, Lint ceiling, Types, Boundaries, Bans, Comments and Reserved files. Four ship as scripts in this skill's `scripts/`, which a builder copies into the repo's `tools/`: File size, Width, Expiry and Markdown. Tests is the stack's own test runner.

Three gates are optional:

| Gate          | Fails when                                                         | Added when                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dead code     | Code nothing reaches, such as an unused export, file or dependency | The stack's tool at its strict setting reports no false positives. Then it runs in the check. In Migrate its gate scout counts dead code for the cutters either way |
| Test value    | A test that a PR adds kills no mutant the other tests miss         | After the run, as a CI job outside the check and the gates command. No run of dunstify runs a mutation tool                                                         |
| UI properties | A property of a web UI fails in a generated run                    | The repo has a web UI. It runs in CI only, as [`ui.md`](ui.md#ui-properties) says                                                                                   |

The Test value job runs the language reference's mutation tool on the source files a PR changes. For each test the PR adds, it runs the tool again without that test, and fails when every mutant the full run killed is still killed. Measure its run time on the repo before it becomes a required job.

## The ceiling

The **ceiling** is the Lint ceiling gate. It turns on every stable lint group at error and every plugin that fits the stack. It includes the groups whose own docs say to hand-pick from them, such as `restriction` in oxlint and clippy. Unfinished groups, such as nursery and preview, stay off as a group.

A rule goes off in one of two ways:

- A **collision** is two rules, or a rule and the formatter or compiler, that no spelling of a construct can satisfy together. The gate scout writes each spelling and runs the tools on them. When every spelling fails a side, it turns one side off, or narrows it with the one option that ends the collision, and the stop lists the collision as settled. A pair that only forbids the construct is a ban, so it goes to the stop.
- Every other rule a scout wants off goes to the stop in one list, with what it flags here, whether its fix adds lines, and the root's pick. Pick off a rule whose fix only adds text that a type, a gate, the formatter or a file such as `LICENSE` already states, such as a copyright line in every file. The rule stays on until the user answers, except a rule that goes off for one file to keep a value, which is an exception. Outside a collision, an option that narrows a rule and a setting that turns a rule off for some files are each a rule turned off, so they go in the same list.

The linter's config is the **ledger**. Each rule that is off carries a one-line reason beside it, which names the collision pair or the item of `design.md` that approved it. The ledger starts with the size rules the language reference names. The rules that cap a file's lines, a function's length or its statement count are off, with the reason "a standing choice", since the File size gate caps a file. The rules for complexity, nesting depth and parameter count stay on.

## Gates no linter ships

No linter ships these gates, so a builder builds them:

- **Boundaries** reject every import the layout map does not allow, and every import from outside a module that reaches past its edge file, at any depth.
- **Bans** reject an API that takes judgment to use well, such as an effect hook, a raw timer or a transport call. Each ban names one **owner**, the single file or folder allowed to use the API, and its message names the function to call instead. A ban covers every spelling of its API, such as `Bun.env` for `process.env`, and its fixture uses each. The owner's exemplar holds that function, written by its exemplar builder or by the mover of its place. A ban holds inside its owner's runtime directory, so its message never points across a boundary.
- **Comments** reject every comment in a source file except a license header at the top of the file, a `#!` line on line 1 of a file and a `/// <reference` line. Doc comments and tool directives are comments too. Linter config files are exempt. Each `//` line is its own comment, so the builder of the comment check rewrites a license header of `//` lines as one block comment, which the rule passes whole.
- **File size** fails when a file is over its cap of 5,000 tokens, counted as its bytes divided by 4 and rounded up. Copy [`scripts/file-size.sh`](../scripts/file-size.sh) into `tools/` and run it as `sh tools/file-size.sh size-limits.txt [<path>...]`. With no path it checks every file git tracks or would track. It skips binary files, the lockfiles `package-lock.json`, `bun.lock`, `bun.lockb`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `go.sum`, `Gemfile.lock` and `composer.lock`, and every file whose `linguist-generated` git attribute is set, so mark codegen in `.gitattributes`. Its message names the folder rule and the placement order. The check runs it, and no hook or lint rule holds file size.
- **Width** fails when a folder under the source root holds more than 20 entries, and its message names the folder rule. Copy [`scripts/width.sh`](../scripts/width.sh) into `tools/` and run it as `sh tools/width.sh size-limits.txt <source root>...`. It skips what git ignores, such as `__pycache__`, and fails with its usage when a root is missing.
- **Reserved files** fails when a registry the map replaces differs from the reserved files it lists. A registry the map keeps has no such gate. Each noun that new product work adds, such as a route, a card or a command, has a reserved filename inside its feature, such as `features/<name>/route.tsx`. Where the stack discovers files in one line, such as `import.meta.glob`, no registry file exists and the gate is that import. Otherwise a generator in the project's language writes the registry from the reserved files, and the check runs it with `--check`, which exits 1 on any difference and names the reserved filename to add instead.
- **Expiry** fails when an exception passes its date. Copy [`scripts/expiry.sh`](../scripts/expiry.sh) into `tools/` and run it as `sh tools/expiry.sh size-limits.txt <linter config>`.
- **Markdown** fails on a `.md` file git tracks or would track outside the paths listed in `markdown-paths.txt`, one shell pattern per line, such as `README.md`, `AGENTS.md`, `CODING_STANDARDS.md` and `docs/adr/*`. Copy [`scripts/markdown.sh`](../scripts/markdown.sh) into `tools/` and run it as `sh tools/markdown.sh markdown-paths.txt`.

`size-limits.txt` sits at the repo root, and File size and Width both read it. Each line raises the cap of one file or folder, such as a folder of test data, as `<path> <limit> <reason...>` split by spaces, with a file's limit in tokens and a folder's in entries. A path with a space in it cannot be listed.

An **exception** is a file over its cap or a rule turned off for one file. It exists only when the user grants it at the stop, or when the root records it under `## Waiting on you` for the user's review. It is a line of `size-limits.txt` or the file's own setting in the ledger, with its reason, and it ends with `until <YYYY-MM-DD>`, at most 90 days out, which the Expiry gate reads. A collision and a rule the user turned off for the whole repo carry no date.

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

Every message names the owner, the edge file, the folder rule or the function to use. Where the tool prints its own text, such as rustc's `E0603`, `CODING_STANDARDS.md` pairs that text with the fix in its gate table. For each gate, write a fixture that breaks it and a test that expects the gate to fail on the fixture. Keep both, with the fixtures outside every path the check scans. Where a gate matches by path, the test copies the fixture into that path and removes it afterward.

## The baseline

In Migrate the baseline builder records a **baseline**, a committed count of the violations left, per file and rule, that may only fall. Use the tool's own baseline where the language reference names one. Where it names none and its kit ships no budget script, write a **budget script** in the project's language with three verbs:

- `record` reads each tool's JSON output and writes the count of violations per file and rule;
- `check` fails when any count is above the committed one, and fails when a count is below it, telling the reader to run `record` and commit the lower count;
- `finish` is the finish command below.

The baselines of File size and Width are lines in `size-limits.txt`, one per file or folder over its cap today, with its token or entry count and the reason `baseline`. Each script fails when the file or folder grows past the count. It also fails when the file or folder shrinks, until the count is lowered to match.

The baseline replaces suppression directives, which the Comments gate rejects. Comments are counted in the baseline with the other violations. A cutter removes them by the rows of its comments file, following step 3 of the **no-comments** skill, which moves what each one says to its destination.

The baseline builder writes three commands:

- The **check** runs every gate and then the tests.
- The **gates command** runs every gate and no test.
- The **finish command** exits 1 while any baseline count is left. Otherwise it deletes every baseline file, the budget script, the pins and itself, and makes the check run each tool with no baseline.

## The check command

The check is one command in the stack's task runner. It runs every gate of the table, cheapest first so a failure answers soonest, and the tests last. Dead code joins it where that gate is added. Test value and UI properties stay outside it. Where the repo has CI, one CI job runs the same command.
