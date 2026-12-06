# Coding standards

`make gates` holds every rule a tool can check, and `make check` runs it and then the tests. This file holds the layout, the gate behind each rule, and the rules that need judgment. The ledger `pyproject.toml` holds each rule that is off with its reason, each ban with its message, and each ban's owner in `per-file-ignores`. `.importlinter` holds the import contracts.

## Layout map

One runtime, so the package `app` in `src/app/` is the runtime directory and no `shared` contract exists.

| Noun                        | Place                                                                                       | Job                                                                                   | Writer              | Imports                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------- |
| Entry file                  | `src/app/__main__.py`                                                                       | runs the command its arguments name, from the registry                                | none                | `app.registry`, edge files of `app.client` and `app.primitives`     |
| Registry                    | `src/app/registry.py`                                                                       | `COMMANDS`, written by `uv run python tools/registry.py` from the reserved files      | none                | feature edge files                                                  |
| Feature                     | `src/app/features/<name>/`: <fill-features>                                                 | one owned folder of product work                                                      | none                | its own files, edge files of features, `app.client`, `app.primitives` |
| Reserved file               | `src/app/features/<name>/_command.py`                                                       | defines `command`, which the feature's `__init__.py` re-exports                       | as a feature        | as a feature                                                        |
| Client `<fill-store-owner>` | `src/app/client/<fill-store-owner>/`                                                        | the one writer of `<fill-store-file>`                                                 | `<fill-store-file>` | its own files, client edge files, `app.primitives`                  |
| Primitives                  | `src/app/primitives/`                                                                       | knows no feature and no outside system, owns no state                                 | none                | its own files                                                       |
| Edge file                   | `__init__.py` of every feature, client module and module of `primitives/`, at every depth   | the one module outside code imports, which re-exports its names through `__all__`     | as its folder       | as its folder                                                       |
| Inner module                | every module and package inside a feature, a client module or a module of `primitives/`     | a part of its parent, named with a leading `_`, such as `_store.py` or `_totals/`        | as its parent    | its own files and what its parent may import                        |
| Tests                       | `tests/`                                                                                    | behavior through the entry file and edge files, and `tests/test_gates.py`             | none                | any module of `app`                                                 |
| Tooling                     | `tools/`, `rules/`, `gate_fixtures/`, root config files                                     | the gate scripts, the registry generator and the fixtures `tests/test_gates.py` runs  | none                | outside `src/`                                                      |

Import a name from the edge file that re-exports it, as in `from app.client.<fill-store-owner> import <name>`.

## Placement order

Place new or moved code by the first question that fits:

1. Does it know no feature and no outside system, and own no state? It goes in `src/app/primitives/`.
2. Does it write a durable value or know an outside system? It goes in `src/app/client/`, in the client that already owns that value or system.
3. Is it a concept with its own interface? It becomes its own package, with an `__init__.py` edge file.

The rest stays in its feature, and what callers use sits in its edge file.

## Folder rule

A file holds at most 5,000 tokens, counted as its bytes divided by 4, and a folder at most 20 entries. A file over the cap becomes a package named for its concept, with what callers use in its `__init__.py` and its parts placed by the placement order, never a suffixed sibling such as `_store_utils.py`. A folder over the cap groups its entries into such packages. A file stays whole past the cap only with an exception.

## Adding a feature

Add `src/app/features/<name>/_command.py` defining `command`, and `src/app/features/<name>/__init__.py` holding `from app.features.<name>._command import command` and `__all__ = ["command"]`. Run `uv run python tools/registry.py`. Never edit `src/app/registry.py` by hand.

## Rules and their gates

`make gates` runs them in this order. Where a tool's message names no fix, the last column does.

| Rule                                                                              | Gate                                                    | Message                                                                               | Fix                                                                                                          |
| --------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| A folder holds at most 20 entries.                                                | `sh tools/width.sh size-limits.txt src`                 | `<path> holds <n> entries, over 20. Folder rule: …`                                   | in the message                                                                                               |
| A file holds at most 5,000 tokens.                                                | `sh tools/file-size.sh size-limits.txt`                 | `<path> is <n> tokens, over the cap of 5000. Apply the folder rule: …`                | in the message                                                                                               |
| An exception ends by its `until` date.                                            | `sh tools/expiry.sh size-limits.txt pyproject.toml`     | `<file>:<line> expired on <date>. …`                                                  | in the message                                                                                               |
| Markdown lives only in the paths of `markdown-paths.txt`.                         | `sh tools/markdown.sh markdown-paths.txt`               | `<path> is markdown outside markdown-paths.txt. …`                                    | in the message                                                                                               |
| Each module inside a feature, a client module or a module of `primitives/` is private. | the naming gate, the `find` line of `make gates`   | `<path> is importable past its edge file. Rename it with a leading underscore.`       | in the message                                                                                               |
| Code is formatted.                                                                | `uv run ruff format --check .`                          | `File would be reformatted`                                                           | run `uv run ruff format`                                                                                     |
| The registry matches the reserved files.                                          | `uv run python tools/registry.py --check`               | `src/app/registry.py differs from the reserved files …`                               | in the message                                                                                               |
| No comments in `src/`, `tests/` or `tools/`, directives included.                 | `uv run ast-grep scan --rule rules/no-comments.yml …`   | `Delete this comment. …`                                                              | in the message                                                                                               |
| Every stable ruff rule holds.                                                     | `uv run ruff check .`, ledger `pyproject.toml`          | `<code> <what it found>`                                                              | change the code. `uv run ruff rule <code>` shows the spelling that passes                                    |
| A call split over lines puts one argument per line, with a trailing comma.        | ruff `COM812`                                           | `COM812 [*] Trailing comma missing`, and `ruff format --check` warns that `COM812` "may cause conflicts" | run `uv run ruff check --fix`, then `uv run ruff format`, which write one argument per line with a trailing comma. `COM812` stays on |
| Each banned API belongs to its owner.                                             | ruff `TID251`, from `banned-api` and `per-file-ignores` | `` `<api>` is banned: Call <function>. ``                                             | in the message                                                                                               |
| A module imports only layers below it.                                            | `uv run lint-imports`, `.importlinter`                  | `app.<lower> is not allowed to import app.<higher>`                                   | move what both need into `app.client` or `app.primitives` by the placement order                             |
| Outside code enters a module through its edge file.                               | `uv run lint-imports`, `.importlinter`                  | `Private modules may only be imported from within their parent package`               | import the name from the module's `__init__.py`, and add it there to `__all__`                               |
| A feature, a client or a primitive never imports the registry.                    | `uv run lint-imports`, `.importlinter`                  | `app.<module> is not allowed to import app.registry`                                  | take what you need as an argument from the entry file                                                        |
| No argument goes unused and no code is unreachable.                               | `uv run vulture src --min-confidence 100`               | `unused variable '<name>' (100% confidence)`, `unreachable code after '<statement>'`  | delete the argument or the code                                                                              |
| The code type-checks under basedpyright's `all`.                                  | `uv run basedpyright`                                   | `error: <what it found> (report<Rule>)`                                               | change the code or its types. `reportAny` and `reportUnknown…` mean: parse the value into a type where it enters |
| Each gate fails on its fixture with its message.                                  | `tests/test_gates.py` in `uv run pytest -q`             | the failed assertion with the gate's output                                           | a new ban needs `gate_fixtures/bans/<api>.py`, one spelling per line                                         |

## Rules that need judgment

- Parse data where it crosses into the program, and trust the type inside.
- A new outside system or durable value gets its own client with a named function, and a `banned-api` entry whose message names it, with the owner's one file in `per-file-ignores`.
- Tests assert what a caller sees through the entry file or a client's edge file.
- An exception carries its reason and an `until` date at most 90 days out.
