# Adopting Dunst in another language

Work through the [porting and conformance checklist](../SPECIFICATION.md#porting-and-conformance-checklist) with the installed toolchain. Use these questions to choose implementation techniques, then prove the answers on a small real project.

## Source root and edge file

- What does the build consider a source root? If each build module has its own, a runtime directory can group modules, a feature can be one module and its edge can be the module's public declarations. Map those units to the [layout map](../SPECIFICATION.md#layout-map-and-allowed-imports).
- Which file makes a folder importable as a unit? If imports name packages instead of paths, test a move: rename the package in its importers and check package dependencies rather than raw filenames.
- Does the compiler see files without an explicit declaration? An undeclared Rust module can pass both formatting and lint checks because neither tool read it. A list of module declarations is itself a registry.
- Can the compiler or bundler type all files matching a pattern? Inspect what the type and import checkers actually see. A dynamic loader can leave only an import of the parent package. If using a [generated registry](../SPECIFICATION.md#discovery-and-registries), pipe the generated text through the formatter's stdin mode before comparing it to the checked-in file.

## Ceiling

Look for an all-rules switch, the installed tool's rule listing and a way to print effective settings for a particular file. Bundled linters often keep rules behind internal plugin switches. Compare strict type checkers on the same source, not their option names. Match the tool's separate line, statement, parameter, complexity and nesting rules to the [ledger](../SPECIFICATION.md#lint-ceiling-and-ledger).

## Known collisions

Start with the linter's documentation on formatter conflicts and opposing rules. Treat entries as candidates, then [try the actual spellings](gates.md#the-ceiling) with the pinned tools.

## Boundaries

Look for a resolved import graph. If you must combine compiler visibility and syntax checks, try a package per runtime and use ast-grep for the remaining restrictions. Prove the combination on a three-folder-deep private import, an allowed import through the edge file, a cycle and a cross-runtime type import. Confirm the tools scanned the fixtures.

## Bans

Try the linter's banned-API setting with a custom message. If it cannot express the scope, use an ast-grep rule per API with just its owner's path excluded. Check how aliases and re-exports resolve before relying on a name match. See [ban coverage](../SPECIFICATION.md#bans) and [fixture design](gates.md#messages-and-fixtures).

## Comment check

Inspect each line, block and documentation form separately with `ast-grep run --pattern '// x' --lang <language> --debug-query=cst .`, substituting the language's syntax. Some grammars use several node kinds; others parse documentation as a bare string statement or attribute. Adapt a [kit rule](gates.md#the-comment-check) and test required tool lines as well as violations.

## Baseline

Check both the linter and type checker for native baseline files. Try a new violation outside the diff, then fix an old one and see if the stale allowance is detected. For uncovered tools, implement the [budget workflow](gates.md#the-baseline) in the project's language using their machine-readable output. Distinguish a failed tool from an empty report.

## Dead code

Find the precise scope of the tool's guarantee and keep a link to it, as in the [Vulture example](python.md#dead-code). A confidence score alone does not establish the [dead code criterion](../SPECIFICATION.md#subtraction).

## Check command

Use the project's existing task runner or a common one for the language. Integrate the [portable scripts](gates.md#portable-scripts) at the repository root. Check that a failure in any intermediate command propagates to the caller and that the tests include the gate self-tests.
