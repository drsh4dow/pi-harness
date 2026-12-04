# Any other language

The dunstify reference for a language that has no file of its own. Answer the questions of the section your workflow step or role file names, from the tools' docs and from a real run.

## Source root and edge file

- Which directory do the language's build tools treat as the source root? Runtime directories go inside it.
- Which file makes a folder importable as one unit, the way `index.ts` or `mod.rs` does? That is a feature's edge file.
- Does the build split the code into modules that each have a source root? Then a runtime directory is a folder of modules, a feature is one module, and its edge is the module's public declarations.
- Do imports name packages, not paths? Then a move renames the package in every importer, and the boundary gate checks module dependencies or package names.
- Does the build compile a file that nothing declares? Where it skips one, as Rust skips a folder with no `mod` line, the list of declarations is a registry.
- Does the bundler or compiler import every file that matches a pattern and type what it imports, as Vite does for `import.meta.glob`? A runtime lookup, such as Python's `importlib`, gives the type checker `Any` and the boundary tool no edge. Where nothing does, write the registry generator in the language, and pipe its text through the formatter's stdin mode so `--check` compares formatted text.

## Ceiling

- **Linter.** Find the switch that turns on every rule or every group, and list the groups from the installed tool.
- **Inner switches.** A linter that bundles other linters often keeps each one's rules behind its own switch. Turn those on too.
- **Type checker.** Where two checkers exist, pick the one whose strictest mode reports more on this repo, measured by running both.
- **Size rules.** Find the linter's rule for each size rule the [ledger](gates.md#the-ceiling) names, and set it as the ledger says.

## Known collisions

Start from the linter's own page on formatter conflicts and on rules that oppose each other. Each entry there is a candidate. It becomes a collision when a file proves it.

## Boundaries

Prefer a tool that checks resolved import edges between directories. Where the language has none, use the compiler's own visibility, such as a package per runtime directory, and an ast-grep rule on import statements for the edges visibility cannot express. The gate holds the edge file at every depth, so prove on a fixture three folders deep that an import from outside a folder past its edge file fails.

## Bans

Use the linter's banned-API setting when it carries a custom message. Otherwise write an ast-grep rule per ban, scoped to every path except the owner. Seed the list with the stack's raw transport, storage, timer, clock and lock APIs.

## Comment check

Set `language` in the rule from [`gates.md`](gates.md#the-comment-check). To find what the grammar calls a comment, give ast-grep a comment as the pattern: `ast-grep run --pattern '// x' --lang <language> --debug-query=cst .` prints the node kind. Repeat it for each comment form the language has, since some grammars use one kind for line comments and another for block comments. Reject the language's doc comment form as well, even where the grammar gives it a kind of its own, the way Python's grammar makes a docstring a string statement.

## Baseline

Check the linter and the type checker for a baseline file or a mode that reports only new violations. A mode that filters by changed lines misses a violation outside the diff, so prefer a baseline file. Where neither exists, write the [budget script](gates.md#the-baseline).

## Dead code

Find a dead-code tool whose own docs name a setting that reports only code certain to be unused, the way vulture's `--min-confidence 100` reports only "code that is guaranteed to be unused". Quote that line with its URL. Where no tool's docs say so, the repo has no Dead code gate, and your answer names the gap.

## Check command

Use the task runner the repo already has. Where it has none, use the language's most common one. Run `expiry.sh` on `size-limits.txt` and on each config file that holds an exception. Run `markdown.sh` from the repo root. `git ls-files` prints paths relative to the working directory, so from a subfolder it checks only that subfolder, against patterns that no longer match.
