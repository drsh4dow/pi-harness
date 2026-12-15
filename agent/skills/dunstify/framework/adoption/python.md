# Python

Start with the [kit mapping](../SPECIFICATION.md#shipped-kit-mapping), [Python template](../templates/python/) and [tallies CLI](../templates/fixtures/python/sample/). The examples use Python 3.14, uv 0.13.9, the [pinned dev group](../templates/python/pyproject.toml) and mutmut 3.10.0.

## Kit

Follow the [installation and migration sequence](gates.md#the-gates). For a migration, format separately with `uvx ruff@0.17.6 format .`. Run `bun /path/to/dunst/scripts/kit.ts python /path/to/repo`, then review the files reported as kept. The installer does not merge a Python project's existing `pyproject.toml` or `Makefile`.

- Use the [sample fills](../templates/fixtures/python/sample-fills.json) to distinguish distribution name, minimum Python version, owner paths and callable names. The import package is `app` independently of the distribution name. If you keep another name, update `src/app/`, `module-name`, `.importlinter`, `tools/registry.py`, `tests/test_gates.py`, `gate_fixtures/` and the layout map together.
- Keep the empty `__init__.py` files in the package, layer folders, `tests/` and `tools/`; Ruff's `INP001` checks for implicit namespaces.
- Review each `approval:` in the ledger with maintainers. In particular, distinguish pytest's use of `assert` (`S101`) from the subprocess and banned-API permissions (`S603`, `TID251`) of the tools and gate harness. The per-file copyright check `CPY001` wants a copyright notice even in empty `__init__.py` files. An SPDX line alone does not satisfy it.
- After filling the project metadata, run `uv sync`. In a new repository without a baseline, omit `tools/budget.py`. In a migration, run `uv run ruff check --fix <path>` for safe fixes before tackling the remaining diagnostics.

## Source root and edge file

Use `__all__` for re-exports from `__init__.py`. Keep private modules and subpackages distinct from public value names: `from app.server.features.billing import total` can register an import of `billing.total` if `total` is also a module. A private `_total.py` avoids the ambiguity. See the [tally edge](../templates/fixtures/python/sample/src/app/features/tally/__init__.py).

`pkgutil.iter_modules` plus `importlib.import_module` can leave basedpyright reporting `reportAny` and import-linter seeing only the parent package. Instead adapt the [generator constants](../templates/python/tools/registry.py) for the filename, export and registry name. Regenerate with `uv run python tools/registry.py`. The generated imports go through feature packages, not `_command.py`. A missing re-export can surface as `reportAttributeAccessIssue`.

For two runtimes in one installation, use subpackages such as `src/app/server/` and `src/app/worker/`. For separately deployed runtimes, consider uv workspace members at `packages/<runtime>/src/<runtime>/` and a separate contract member.

## Ceiling

On upgrades, inspect Ruff's installed rules and resolved settings:

```sh
uv run ruff rule --all --output-format json
uv run ruff check --show-settings
```

Filter the JSON by `status == "Stable"`. A `preview` value of `false` also matches removed rules. Compare with `linter.rules.enabled` for representative source and tests. `ALL` gains new rules on upgrades, including framework groups such as `DJ`, `FAST` and `PD`. Check plugin-specific options as well. For basedpyright, use the diagnostic settings table for `all` rather than assuming it includes discouraged rules.

At the kit versions, `PLR0915` counts statements; there is no separate line-count lint for files or functions. Check `C901`, `PLR0912`, `PLR0913`, `PLR0917` and `PLR0911` separately when auditing the [ledger](../SPECIFICATION.md#lint-ceiling-and-ledger). `PLR1702` for nesting is preview.

## Known collisions

The [docstring cases](../templates/fixtures/python/collisions/) and [collision test](../templates/python-collisions.test.ts) demonstrate why enforcing `D100` conflicts with rejecting docstrings. An assigned string is a useful control.

A formatter warning alone is not a collision. For `COM812`, try one argument per line with a trailing comma. `uv run ruff check --fix` followed by `uv run ruff format` can satisfy both even though `ruff format --check` warns every run. Tabs can add `W191` to the warnings; single quotes can add `Q000` and `Q003`.

## Boundaries

Adapt the [single-runtime contracts](../templates/python/.importlinter) rather than replacing them wholesale. The budget script edits INI via `configparser`. For `server` and `worker`, change the layers container to `app.*`, adapt the forbidden root-module paths to each runtime, retain `private_modules`, and add contracts such as:

```ini
[importlinter:contract:runtimes]
name = Runtimes stay apart
type = independence
modules =
    app.server
    app.worker

[importlinter:contract:primitives]
name = Primitives import no contract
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

- Parentheses in `layers` mark a layer optional. Scope the contract to the containers using those layers. In a uv workspace, use `root_packages` with all members instead of `root_package` and run `uv run lint-imports` at the workspace root.
- `private_modules` restricts modules beginning with `_` to the parent package and its descendants. It does not require that prefix. The [Makefile's naming check](../templates/python/Makefile) catches plain filenames and folder names below a feature, client or primitive.
- Include `if TYPE_CHECKING:` imports in negative fixtures: import-linter sees them. Check for an actual contract violation, not just exit 1 from a bad package or config.

## Bans

Ruff's `TID251` behaves differently for module and attribute names. `os.environ` catches `os.environ.get(...)`; `datetime.datetime.now` catches `datetime.now()` after `from datetime import datetime`. A module key such as `subprocess` rejects the import, not every later `subprocess.run(...)` expression.

Keep each `banned-api` message, the owner's `per-file-ignores` entry and the corresponding [fixture](../templates/python/gate_fixtures/bans/) together. The [gate tests](../templates/python/tests/test_gates.py) use `gate_fixtures/bans/<key>.py`. Ignoring `TID251` exempts the file from **every** such ban. Use one narrow owner file and add a separate check if an owner could cross another owner's boundary.

## Comment check

The [Python rule](../templates/python/rules/no-comments.yml) scans `src tests tools`. To inventory a module before installation:

```sh
uvx --from ast-grep-cli==0.51.3 ast-grep scan --rule /path/to/dunst/templates/python/rules/no-comments.yml --report-style short src/app
```

Each `#` line is a separate node, including `# noqa` and `# type: ignore`. Docstrings are bare string statements, so the rule handles those separately from assigned strings. A leading blank line is not a comment node; Ruff `EXE004` catches a shebang after one.

## Baseline

Run `uv run python tools/budget.py record`, `uv run python tools/budget.py` to check, and `uv run python tools/budget.py finish` at zero. Read the [budget script](../templates/python/tools/budget.py) and [cleanup precautions](gates.md#the-baseline). Stage what `record` writes before checking: the script compares basedpyright's baseline with the Git index.

- `.basedpyright/baseline.json` comes from `--writebaseline`. `finish` removes the entire `.basedpyright/` directory.
- `.importlinter` records `ignore_imports` under the affected contract. Updating paths during a move means renaming **dotted module names** here, not filesystem paths.
- `budget.txt` counts Ruff codes, comment matches and Vulture findings. The script uses Ruff's `concise` and ast-grep's `short` output to avoid the `Any` returned by `json.loads` under `reportAny`.
- Rename filesystem paths in the type baseline, `budget.txt` and `size-limits.txt` when moving files.

## Dead code

[Vulture](https://github.com/jendrikseipp/vulture) limits its guarantee to the analyzed files. `uv run vulture src --min-confidence 100` reports unused arguments and unreachable code at this setting and exits 3 on a finding. Lower confidence levels are estimates, not equivalent evidence.

## Mutation tool

For [Test value](gates.md#the-check-command), pin mutmut in the `dev` group and configure it in `pyproject.toml`:

```toml
[tool.mutmut]
source_paths = ["src/"]
pytest_add_cli_args_test_selection = ["tests/"]
```

`uv run mutmut run "app.features.billing.*"` selects by dotted module name. `uv run mutmut results --all true` lists mutant identities and statuses such as `killed`, `survived` and `no tests`. Compare the killed set after removing each added test; both commands can exit 0 with survivors. Ignore `mutants/` in Git.

## Check command

Use `make gates` or `make check`; `uv check` runs ty, not the kit's toolchain. Keep the five Makefile lines from the comment scan through basedpyright synchronized with `RAW_STEPS` in the budget script. Include `tests/test_gates.py` even if you replace the test command.

An excluded file can stay invisible to basedpyright even when named explicitly. Import-linter inspects the installed package. The gate tests therefore place those fixtures under `src/` for the check and remove them afterward.
