# Python

The kit was checked on ruff 0.17.6, basedpyright 1.40.2, import-linter 2.17, ast-grep 0.51.3, vulture 2.16, pytest 9.2.0, uv 0.13.9 and Python 3.14. The mutation tool was checked on mutmut 3.10.0.

## Kit

The kit in [`templates/python/`](../templates/python/) holds every config and gate of a one-runtime uv repo, at the versions above. Copy it, fill in the repo's values, and author nothing it already holds:

```sh
bun <this skill>/scripts/kit.ts python <repo>
cd <repo> && uv sync
```

It holds:

- `pyproject.toml`, with the six tools pinned in the `dev` group, the ceiling and its ledger, the bans and basedpyright's `all`;
- `.importlinter`, with the import contracts;
- `Makefile`, with the check and the gates command;
- `rules/no-comments.yml`, the comment check;
- `tools/registry.py`, the registry generator, and `src/app/registry.py`, the empty registry it writes;
- `tools/budget.py`, the budget script;
- `tests/test_gates.py`, with its fixtures in `gate_fixtures/`;
- `CODING_STANDARDS.md` and `AGENTS.md`;
- `size-limits.txt`, `markdown-paths.txt` and `.gitignore`;
- the empty `__init__.py` of `src/app/` and its `features/`, `client/` and `primitives/`, and of `tests/` and `tools/`, which ruff `INP001` requires.

`kit.ts` copies each kit file, and this skill's `file-size.sh`, `width.sh`, `expiry.sh` and `markdown.sh` into `tools/`. It merges no file for Python. A file the repo already has stays, such as its own `pyproject.toml`, and the script prints `kept <path>` with the kit's path, so fold that one in by hand. A kept `src/app/registry.py` needs no folding, since `uv run python tools/registry.py` writes it. A second run changes nothing.

The import package is `app`, in `src/app/`. `pyproject.toml` names it in `module-name`, and `.importlinter`, `tools/registry.py`, `tests/test_gates.py`, `gate_fixtures/` and `CODING_STANDARDS.md` name it too, so a repo that keeps another name renames it in each.

In Migrate, the baseline builder formats the repo with `uvx ruff@0.17.6 format .` and commits that alone before it runs `kit.ts`. In Create, the base builder deletes `tools/budget.py`, since a new repo has no baseline. The kit's collisions are proven, so a mover may run `uv run ruff check --fix <place>` for ruff's safe fixes before it fixes the rest by hand.

The kit marks each value `design.md` decides with a `<fill-…>` placeholder. Replace each one with the repo's own. The gates test fails while one is left, naming its file and line. The values sit in these files:

- `pyproject.toml` takes `<fill-repo-name>` and `<fill-python-version>` in `[project]`. Each ban takes the function to call in its `banned-api` message and its owner's one file in `per-file-ignores`, as `<fill-http-function>` and `<fill-http-owner>`, and the same for `process`, `settings`, `db`, `tasks` and `clock`. Delete a ban the map gives no owner, with its `per-file-ignores` line and its `gate_fixtures/bans/<key>.py`.
- The ledger in `pyproject.toml` ships each `approval:` reason without its item of `design.md`. Write that item into each reason, and delete each approval `design.md` does not hold.
- `AGENTS.md` takes `<fill-repo-name>`.
- `CODING_STANDARDS.md` takes `<fill-features>`, `<fill-store-owner>`, `<fill-store-file>` and every other row of the layout map. Keep the gate table.
- `tools/registry.py` holds no placeholder. Its constants name the reserved file `_command.py`, the export `command` each one holds, and the registry `COMMANDS` in `src/app/registry.py`. With no registry to replace, delete both files, the `--check` line in `gates`, its case in `tests/test_gates.py`, `gate_fixtures/reserved/` and the contract `Owned folders import no root module` in `.importlinter`.
- `markdown-paths.txt` and `size-limits.txt` take the paths the repo adds and the exceptions the user grants.

At the stop, the root lists the ledger's rules off from `pyproject.toml`. The collision `D` and the standing choice `PLR0915` take `n/a` for the count. The approvals go to the user: `CPY001` for the whole repo, `S101` in `tests/**`, and `S603` and `TID251` in `tools/*.py` and `tests/test_gates.py`, which run each gate's tool. Add the rules the repo's own config had off.

## Source root and edge file

The source root is `src/app/` and a feature's edge file is its `__init__.py`. A runtime directory is a subpackage, such as `src/app/server/`. Runtimes that deploy apart become uv workspace members at `packages/<runtime>/src/<runtime>/`, with the contract as one more member. Re-export a feature's names from its edge file through `__all__`, which ruff and basedpyright both accept, and import those names. Inside a feature, a client module or a module of `primitives/`, name every module and package but the edge file with a leading underscore, such as `_summary.py` or `_totals/`, at every depth. `from app.server.features.billing import total` records an import of `billing.total` when `total` is a module, and the boundary gate rejects it.

Python has no discovery the ceiling accepts. A registry built from `pkgutil.iter_modules` and `importlib.import_module` fails basedpyright with `reportAny`, and import-linter records only an import of the parent package. So the kit's `tools/registry.py` writes the registry, which imports each feature through its edge file, such as `from app.features import billing, notes`, since `private_modules` rejects an import of `billing._command` from outside `billing`. A feature whose `__init__.py` lacks the name fails basedpyright with `reportAttributeAccessIssue`.

## Ceiling

The kit's `pyproject.toml` holds the ceiling, `select = ["ALL"]` with basedpyright's `typeCheckingMode = "all"`. Its ledger is the `ignore` list and the approvals in `per-file-ignores`, each with its reason as a `#` comment beside it.

- Pin every tool exactly, since `ALL` gains rules on each ruff upgrade. `ALL` holds every plugin ruff implements, framework groups such as `DJ`, `FAST` and `PD` included. Leave `preview` unset.
- List ruff's rules with `uv run ruff rule --all --output-format json` and keep the entries whose `status` key is `Stable`, because `"preview": false` also matches removed rules. `uv run ruff check --show-settings` prints the resolved set under `linter.rules.enabled`.
- basedpyright has no command that lists rules. `all` sets every rule in the table on its configuration docs page to error, except the ones that table marks discouraged.
- `PLR0915` is the only rule that caps a function's statements, and no rule caps its lines or a module's lines. `C901`, `PLR0912`, `PLR0913`, `PLR0917` and `PLR0911` stay on at their defaults, 10, 12, 5, 5 and 6. The nesting rule `PLR1702` is preview, so the ceiling has no nesting cap. The File size gate of [`gates.md`](gates.md#the-gates) holds a module's size.
- `CPY001` is stable and wants a `# Copyright <year> <owner>` line atop every file, empty `__init__.py` included. An SPDX line alone fails it. Its fix only adds text that `LICENSE` states, so the kit turns it off as an approval.

## Known collisions

Each pair has a proof folder in `templates/fixtures/python/collisions/`, named `<off side>--<kept side>`, which [`templates/python-collisions.test.ts`](../templates/python-collisions.test.ts) runs. The test also checks that the formatter and `ruff check --fix` agree. These pairs are proven at the kit's versions, so a gate scout takes them as settled:

- `D` with the comment check. `D100` wants a docstring in every module, and the comment check rejects every docstring. `D` is off.

A collision you find later gets its proof folder beside its ledger entry.

`COM812` is no collision with the formatter, so it stays on. The formatter puts the arguments of a call too long for one line on one indented line, which fails `COM812`. One argument per line with a trailing comma passes both, and `uv run ruff check --fix` then `uv run ruff format` writes it, which the test proves.

`ruff format --check` warns about each lint rule that may conflict with the current `[tool.ruff.format]` settings. At the defaults it names only `COM812`, on every run, and the kit accepts that warning. Tabs add `W191`, and single quotes add `Q000` and `Q003`.

## Boundaries

The kit's `.importlinter` holds the contracts of one runtime, in INI, so the budget script can write `ignore_imports` with `configparser`. For runtimes `server` and `worker` and the contract `shared`, use these contracts:

```ini
[importlinter]
root_package = app

[importlinter:contract:runtimes]
name = Runtimes stay apart
type = independence
modules =
	app.server
	app.worker

[importlinter:contract:layers]
name = Features over client over primitives
type = layers
containers = app.*
layers =
	(features)
	(client)
	(primitives)

[importlinter:contract:private-modules]
name = Inner modules stay inside their parent
type = private_modules

[importlinter:contract:primitives]
name = Primitives import nothing from the app
type = forbidden
source_modules = app.*.primitives
forbidden_modules = app.shared

[importlinter:contract:shared]
name = The contract imports no runtime
type = forbidden
source_modules = app.shared
forbidden_modules =
	app.server
	app.worker
```

- `uv run lint-imports` exits 1 when a contract breaks. It counts imports under `if TYPE_CHECKING:`, so runtimes stay apart for types too.
- Parentheses mark a layer optional, so a runtime may lack one. For a runtime that holds its owned folders directly, keep it out of the layers contract.
- `private_modules` lets only a module's parent package and that package's descendants import a module whose name starts with `_`, which holds every edge file at every depth. A feature, a client module, a module of `primitives/` and a contract keep plain names, so the other contracts judge those imports.
- Nothing in import-linter checks the names, so the kit's `Makefile` runs a naming gate, a `find` line that fails on every plain name inside a feature, a client module or a module of `primitives/`.
- In a uv workspace, list every member in `root_packages` in place of `root_package`, and run `lint-imports` from the workspace root.

## Bans

The kit seeds six bans in ruff's `banned-api` (rule `TID251`), each with its message, and names each owner in `per-file-ignores`. A key that names an attribute, such as `os.environ` or `datetime.datetime.now`, matches its imports and its attribute access, so `os.environ.get(...)` and `datetime.now()` after `from datetime import datetime` both fail. A key that names a module, such as `subprocess` or `sqlite3`, matches only the `import` and `from` lines, so `subprocess.run(...)` after the import passes. An owner path is exempt from every ban, so give each owner its own file and list that file alone.

## Comment check

The kit's `rules/no-comments.yml` is the rule of [`gates.md`](gates.md#the-comment-check) for Python, and the check scans `src tests tools`. A comment classifier runs before the kit is in the repo, so it lists its module's comments with the kit's rule from this skill, one `file:line:column` line each:

```sh
uvx --from ast-grep-cli==0.51.3 ast-grep scan --rule <this skill>/templates/python/rules/no-comments.yml --report-style short <module>
```

Python has one comment kind, `comment`, and each `#` line is its own node, so a license header keeps only its Copyright and SPDX lines, at the top of the file. A docstring is a string statement, so the rule's second branch rejects it with every other bare string. Directives such as `# noqa` and `# type: ignore` are comments, so the check rejects them. A `#!` line passes only as the first line of the file. The rule cannot see blank lines, so ruff `EXE004` rejects a `#!` line after one.

## Baseline

The kit's `tools/budget.py` holds the baseline. It parses ruff's `concise` output and ast-grep's `--report-style short`, since `json.loads` returns `Any`, which basedpyright `all` rejects with `reportAny`. Each verb reads the tools' own output, so a rerun after a crash converges:

- `uv run python tools/budget.py record` is the record command. It writes basedpyright's own baseline, `.basedpyright/baseline.json`, through `--writebaseline`, and each import that breaks a contract as an `ignore_imports` entry of that contract in `.importlinter`. It writes to `budget.txt` the counts no native baseline holds, each ruff code, comment-check match and vulture finding, per file and rule. It writes a `baseline` line in `size-limits.txt` for each file over the size cap and each folder over 20 entries, and swaps the five raw tool lines of `gates` for `uv run python tools/budget.py`. Once `budget.txt` exists, `record` writes only lower counts: it exits 1 and writes nothing while any count is above the baseline or new to it, and names each one. Commit what it writes.
- `uv run python tools/budget.py`, the step of `gates` while a baseline exists, fails on a count above the baseline. It also fails on a count below it, so you run `record` and commit the lower count. It reads `.basedpyright/baseline.json` against the index, so stage what `record` writes before you run it.
- `uv run python tools/budget.py finish` is the finish command. It exits 1 while any count, ignored import, `baseline` line or basedpyright error is left. Then it deletes `budget.txt`, `.basedpyright/`, the [pins](pins.md) in `pins/` and itself, and restores the raw tool lines in `gates`.

`budget.txt`, `.basedpyright/baseline.json` and `size-limits.txt` key each entry by file path, and `ignore_imports` by dotted module path, so a mover's move script renames the moved file in all four.

## Dead code

The Dead code gate is `uv run vulture src --min-confidence 100`. Its [README](https://github.com/jendrikseipp/vulture) says "Use `--min-confidence 100` to only report code that is guaranteed to be unused within the analyzed files." At 100 it reports only unused function, method and class arguments and unreachable code, and exits 3 on a finding. The README calls lower values "very rough" estimates, so the gate runs at 100 alone.

## Mutation tool

The optional Test value gate runs mutmut in CI, outside the check. Pin it in the `dev` group. It reads `[tool.mutmut]` in `pyproject.toml`:

```toml
[tool.mutmut]
source_paths = ["src/"]
pytest_add_cli_args_test_selection = ["tests/"]
```

`uv run mutmut run "app.billing.*"` runs the mutants of one module, matched by dotted name, the edge file's included. `uv run mutmut results --all true` lists each mutant with its status, such as `killed`, `survived` or `no tests`, so the gate compares the `killed` mutants of its two runs. `mutmut run` and `mutmut results` exit 0 while mutants survive. Add `mutants/`, where mutmut writes its work, to `.gitignore`. A rerun after you delete a test tests the killed mutants again.

## Check command

`uv check` runs ty, not this stack. The kit's `Makefile` holds the check `make check`, which runs `make gates` and then `uv run pytest -q`, and the gates command `make gates`, which runs every gate cheapest first and no test: the four script gates, the naming gate, `ruff format --check`, the registry's `--check`, the comment check, `ruff check`, `lint-imports`, vulture and basedpyright. Put the repo's own test command in place of `uv run pytest -q`, with `tests/test_gates.py` in what it runs. Keep the five lines from the comment check to basedpyright as the kit ships them, since `record` swaps them for `uv run python tools/budget.py` and `finish` swaps them back.

`gate_fixtures/` sits in ruff's `extend-exclude` and basedpyright's `exclude`. basedpyright skips an excluded file even when a run names it by path, so the types test copies its fixture into `src/app/`. import-linter reads only the installed package, so the boundary tests copy theirs into `src/` too, and each test deletes its copy afterward.
