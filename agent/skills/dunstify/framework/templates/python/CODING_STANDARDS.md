# Coding standards

`make check` runs gates then tests. `make gates` skips tests. `pyproject.toml` lists disabled rules with reasons, ban messages and owners (`per-file-ignores`). `.importlinter` defines import contracts.

The public commands compare the Turbo plan with `tools/workspace.ts` before dispatch. Review it alongside `package.json` and `turbo.json` when projects or checks change. Run `node tools/workspace.ts` to inspect coverage. Use `make check:cold` to bypass task reuse.

## Layout map

One runtime: package `app` in `src/app/`, no `shared` contract. Cross modules only through edge files: `from app.client.<fill-store-owner> import <name>`.

| Noun | Place | Job | Writes | Allowed imports |
| --- | --- | --- | --- | --- |
| Entry file | `src/app/__main__.py` | Run the named command | none | `app.registry`, `app.client`, `app.primitives` |
| Registry | `src/app/registry.py` | `COMMANDS` from reserved files | none | features |
| Feature | `src/app/features/<name>/` | Product work: <fill-features> | none | own files, features, `app.client`, `app.primitives` |
| Reserved file | `src/app/features/<name>/_command.py` | Define `command` | as feature | as feature |
| Client `<fill-store-owner>` | `src/app/client/<fill-store-owner>/` | Sole writer | `<fill-store-file>` | own files, clients, `app.primitives` |
| Primitives | `src/app/primitives/` | Stateless, independent of features and external systems | none | own files |
| Edge file | `__init__.py` at every depth in features, clients and primitives | Re-export public names through `__all__` | as folder | as folder |
| Inner module | Nested module or package in those layers | Private part prefixed `_`, e.g. `_store.py` or `_totals/` | as parent | own files, parent's imports |
| Tests | `tests/` | Entry and edge behavior, `tests/test_gates.py` | none | any `app` module |
| Tooling | `tools/`, `rules/`, `gate_fixtures/`, root configs | Gates, generator, gate test fixtures | none | outside `src/` |

## Placement order

First match for new or moved code:

1. Stateless and independent of features and external systems: `src/app/primitives/`.
2. Writes a durable value or knows an external system: its existing owner in `src/app/client/`.
3. Concept with its own interface: a package with an `__init__.py` edge file.

Keep the rest in its feature. Export the public interface from the edge file.

## Folder rule

Unless exempt, turn oversized files into packages named for their concepts. Export through `__init__.py` and apply placement order to the parts. Never add siblings like `_store_utils.py`. Group wide folders by concept the same way.

## Adding a feature

Define `command` in `src/app/features/<name>/_command.py`. In `src/app/features/<name>/__init__.py` write `from app.features.<name>._command import command` and `__all__ = ["command"]`. Run `uv run python tools/registry.py`. Never edit `src/app/registry.py` by hand.

## Rules and their gates

| Rule (in run order) | Gate | Fix |
| --- | --- | --- |
| ≤20 entries/folder | `sh tools/width.sh size-limits.txt src` | |
| ≤5,000 tokens/file (`ceil(bytes / 4)`) | `sh tools/file-size.sh size-limits.txt` | |
| No expired exceptions | `sh tools/expiry.sh size-limits.txt pyproject.toml` | |
| Markdown only in `markdown-paths.txt` paths | `sh tools/markdown.sh markdown-paths.txt` | |
| Private inner modules | `find` in `Makefile` | Prefix with `_` |
| Formatting | `uv run ruff format --check .` | `uv run ruff format` |
| Registry matches reserved files | `uv run python tools/registry.py --check` | |
| No comments or directives | `uv run ast-grep scan --rule rules/no-comments.yml src tests tools` | |
| All stable Ruff rules | `uv run ruff check .`, ledger `pyproject.toml` | Follow `uv run ruff rule <code>` |
| Multiline calls: one argument per line, trailing comma | Ruff `COM812` | `uv run ruff check --fix`, then `uv run ruff format`. Keep `COM812` despite `ruff format --check` warning it "may cause conflicts" |
| Banned APIs only in owners | Ruff `TID251`: `banned-api`, `per-file-ignores` | |
| Import only lower layers | `uv run lint-imports`, `.importlinter` | Move shared code to `app.client` or `app.primitives` by placement order |
| Enter through edge files | `uv run lint-imports`, `.importlinter` | Import from `__init__.py`; add the name to `__all__` |
| No registry imports in features, clients or primitives | `uv run lint-imports`, `.importlinter` | Pass arguments from the entry file |
| No unused arguments or unreachable code | `uv run vulture src --min-confidence 100` | Delete them |
| Type checking (`all`) | `uv run basedpyright` | Fix code or types. For `reportAny` and `reportUnknown…`, parse at the boundary |
| Each fixture fails with the expected message | `tests/test_gates.py` in `uv run pytest -q` | Add `gate_fixtures/bans/<api>.py` per ban, one spelling per line |

## Rules that need judgment

- Parse incoming data. Trust the type inside.
- Give each new external system or durable value a client. Name its function in `banned-api` and its one owner file in `per-file-ignores`.
- Test observable behavior through the entry file or a client's edge file.
- Give exceptions a reason and an `until` date at most 90 days out.
