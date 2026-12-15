# Python

## Kit

[Python template](../templates/python/) and [tallies CLI](../templates/fixtures/python/sample/): [single runtime](../SPECIFICATION.md#shipped-kit-mapping), Python 3.14, uv 0.13.9, [pinned dev group](../templates/python/pyproject.toml).

1. [Apply the `python` kit](gates.md#the-gates). For migrations, format separately first: `uvx ruff@0.17.6 format .`. Merge existing `pyproject.toml` and `Makefile` by hand.
2. [Fill](../templates/fixtures/python/sample-fills.json) distribution name, minimum Python version, owner paths and callables. The import package stays `app` regardless of distribution. To rename, update `src/app/`, `module-name`, `.importlinter`, `tools/registry.py`, `tests/test_gates.py`, `gate_fixtures/` and the layout map together.
3. Keep empty `__init__.py` files in the package, layers, `tests/` and `tools/` to avoid Ruff `INP001` (implicit namespaces).
4. Run `uv sync` and, with Node 26, `npm install --ignore-scripts` for [workspace checks](nx.md). For migrations, apply safe fixes with `uv run ruff check --fix <path>` and review remaining findings. For new projects without baselines, omit `tools/budget.py`.

## Source root and edge file

**Public names:** re-export via `__all__` in `__init__.py` ([example](../templates/fixtures/python/sample/src/app/features/tally/__init__.py)). Give private modules and subpackages distinct names: `from app.server.features.billing import total` can register `billing.total` if `total` is also a module. Use `_total.py`.

**Discovery:** set filename, export and registry name in the [generator](../templates/python/tools/registry.py). Run `uv run python tools/registry.py`. Imports target feature packages, not `_command.py`; check missing re-exports for `reportAttributeAccessIssue`. Avoid `pkgutil.iter_modules` with `importlib.import_module`: basedpyright may flag `reportAny` while import-linter sees only the parent.

**Multiple runtimes:** for one installation, use `src/app/server/` and `src/app/worker/`. For separate deployments, consider uv workspace members at `packages/<runtime>/src/<runtime>/` plus a contract member.

## Ceiling

Review each [ledger](../SPECIFICATION.md#lint-ceiling-and-ledger) `approval:` with maintainers. Separate pytest's `assert` permission (`S101`) from tool and gate test permissions for subprocesses and banned APIs (`S603`, `TID251`). `CPY001` requires copyright even in empty `__init__.py` files; SPDX alone fails.

On upgrades, compare installed rules and resolved settings:

```sh
uv run ruff rule --all --output-format json
uv run ruff check --show-settings
```

- Compare `status == "Stable"` with `linter.rules.enabled` for representative source and tests. `preview: false` includes removed rules.
- Check plugin options and new `ALL` rules, including `DJ`, `FAST` and `PD`.
- `PLR0915` counts statements; this Ruff lacks file and function line-count lints. Check `C901`, `PLR0912`, `PLR0913`, `PLR0917` and `PLR0911` separately. Nesting (`PLR1702`) is preview.
- Check basedpyright's diagnostic settings table for discouraged rules missing from `all`.

## Known collisions

The [docstring fixtures](../templates/fixtures/python/collisions/) and [test](../templates/python-collisions.test.ts) show `D100` conflicts with rejecting docstrings. Use an assigned string as a control.

Formatter warnings don't prove collisions. For `COM812`, try one argument per line with a trailing comma. `uv run ruff check --fix` then `uv run ruff format` can satisfy both despite repeated `ruff format --check` warnings. Tabs can add `W191`; single quotes, `Q000` and `Q003`.

## Boundaries

Adapt the [single-runtime contracts](../templates/python/.importlinter). Keep INI for the budget script's `configparser`. For `server` and `worker`, set the layers container to `app.*`, adjust forbidden root-module paths per runtime, retain `private_modules` and add:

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

- Parentheses in `layers` mean optional. Scope contracts to relevant containers. In uv workspaces, replace `root_package` with `root_packages` listing all members; run `uv run lint-imports` at workspace root.
- `private_modules` restricts `_` modules to their parent package and descendants but doesn't require the prefix. The [Makefile](../templates/python/Makefile) checks file and folder names below features, clients and primitives.
- Include `if TYPE_CHECKING:` imports in negative fixtures: import-linter sees them. Assert a contract violation, not exit 1 from invalid packages or config.

## Bans

Pair each `banned-api` message with its owner's `per-file-ignores` entry and a [fixture](../templates/python/gate_fixtures/bans/) at `gate_fixtures/bans/<key>.py` for the [gate tests](../templates/python/tests/test_gates.py).

Test Ruff `TID251` keys:

- `os.environ` catches `os.environ.get(...)`.
- `datetime.datetime.now` catches `datetime.now()` after `from datetime import datetime`.
- `subprocess` rejects the import, not every later `subprocess.run(...)`.

Ignoring `TID251` exempts the file from **every** such ban. Isolate each owner in one small file; add a separate check if another owner's API is reachable.

## Comment check

The [Python rule](../templates/python/rules/no-comments.yml) scans `src tests tools`. Pre-install inventory:

```sh
uvx --from ast-grep-cli==0.51.3 ast-grep scan --rule /path/to/dunst/templates/python/rules/no-comments.yml --report-style short src/app
```

Each `#` line is a separate node, including `# noqa` and `# type: ignore`. The rule distinguishes bare string statements (docstrings) from assigned strings. Blank lines aren't comment nodes; Ruff `EXE004` catches shebangs after them.

## Baseline

1. `uv run python tools/budget.py record`. **Stage the result**: the [budget script](../templates/python/tools/budget.py) compares basedpyright's baseline with the Git index.
2. Check with `uv run python tools/budget.py`.
3. At zero, review [cleanup precautions](gates.md#the-baseline). `uv run python tools/budget.py finish` also deletes **all of `.basedpyright/`**.

On moves, rename **dotted module names** in the affected `.importlinter` contract's `ignore_imports` and **paths** in `.basedpyright/baseline.json` (from `--writebaseline`), `budget.txt` and `size-limits.txt`.

`budget.txt` counts Ruff codes, comment matches and Vulture findings. Ruff `concise` and ast-grep `short` avoid `json.loads` returning `Any` under `reportAny`.

## Dead code

`uv run vulture src --min-confidence 100` reports unused arguments and unreachable code (exit 3). [Vulture](https://github.com/jendrikseipp/vulture) guarantees only analyzed files. Lower confidence levels are estimates.

## Mutation tool

For [Test value](gates.md#the-check-command), pin mutmut in `dev` (example: 3.10.0). In `pyproject.toml`:

```toml
[tool.mutmut]
source_paths = ["src/"]
pytest_add_cli_args_test_selection = ["tests/"]
```

Select dotted names with `uv run mutmut run "app.features.billing.*"`. `uv run mutmut results --all true` lists IDs and statuses (`killed`, `survived`, `no tests`). Compare killed IDs after removing each new test; both commands can exit 0 with survivors. Git-ignore `mutants/`.

## Check command

Use `make gates` or `make check`; `uv check` runs ty instead. Match the five `native-gates` lines from comment scan through basedpyright to budget `RAW_STEPS`. Keep `tests/test_gates.py` in any replacement test command.

Even explicit paths can be excluded by basedpyright. Import-linter checks the installed package. Gate tests temporarily place these fixtures under `src/`.
