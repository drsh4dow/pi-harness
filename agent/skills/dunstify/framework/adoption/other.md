# Adopting Dunst in another language

Apply the [porting and conformance checklist](../SPECIFICATION.md#porting-and-conformance-checklist) to a small real project. Test installed tools, not just documented options.

## Source root and edge file

- **[Map build units](../SPECIFICATION.md#layout-map-and-allowed-imports).** If each module has a source root, group modules by runtime. A feature can be one module with public declarations as its edge.
- **Move a folder.** Which file makes it importable? For package imports, rename the package in importers and check package dependencies, not filenames.
- **Add an undeclared file.** Verify compiler, formatter and linter see it. Rust can silently skip undeclared modules; module lists are registries.
- **Check discovery.** Verify compiler or bundler typing for every match. Inspect the graph: dynamic loaders may expose only the parent package. Format [generated registries](../SPECIFICATION.md#discovery-and-registries) via stdin before comparing with committed files.

## Ceiling

Find the all-rules switch, list installed rules and print effective source settings. Check internal plugin switches. Compare strict type checkers on identical source. Match line, statement, parameter, complexity and nesting rules separately to the [ledger](../SPECIFICATION.md#lint-ceiling-and-ledger).

## Known collisions

Treat listed formatter conflicts and opposing rules as candidates. [Test each spelling](gates.md#the-ceiling) with pinned tools.

## Boundaries

Prefer a resolved import graph. Otherwise combine per-runtime packages, compiler visibility and ast-grep. Test private access three folders deep, allowed edge access, a cycle and a cross-runtime type import. Confirm fixture coverage.

## Bans

Try native API bans with custom messages. If scope is insufficient, use one ast-grep rule per API excluding only its owner. Test aliases and re-exports before trusting name matches. See [ban coverage](../SPECIFICATION.md#bans) and [fixtures](gates.md#messages-and-fixtures).

## Comment check

Inspect line, block and documentation forms separately. Substitute language and syntax:

```sh
ast-grep run --pattern '// x' --lang <language> --debug-query=cst .
```

Check for multiple node kinds, bare strings and documentation attributes. Adapt a [kit rule](gates.md#the-comment-check); test required tool lines and violations.

## Baseline

Try native lint and type baselines. Verify a new violation outside the diff fails, then fix an old one and verify its stale allowance fails. For uncovered tools, implement the [budget workflow](gates.md#the-baseline) in the project language with machine-readable reports. Distinguish tool failure from empty output.

## Dead code

Link to the tool's precise guarantee, as for [Vulture](python.md#dead-code). Confidence alone fails the [dead code criterion](../SPECIFICATION.md#subtraction).

## Check command

Adapt the [Turbo setup and coverage tests](turbo.md) to the language's manifests and native commands. Run [portable scripts](gates.md#portable-scripts) at the repository root. Verify intermediate failures propagate and gate self-tests run.
