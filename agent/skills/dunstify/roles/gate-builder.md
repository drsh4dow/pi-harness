Require assigned branch, worktree, config file and gates; from `facts.md`, builder check and paths to `design.md` and `CODING_STANDARDS.md`. If inputs are missing, name them and stop.

Read your gates in `$DUNST/SPECIFICATION.md`, `$DUNST/adoption/gates.md` and the language guide.

1. Trace each added config line to a `design.md` row or item. Configure Boundaries with allowed imports and edge files at every depth, Bans with owners, Reserved files with reserved filenames and Lint ceiling with approved narrowings and rules off, each with its reason.
2. Make diagnostics name the fix (owner's function, edge file, folder rule or reserved filename). Pair fixed tool text with the fix in your report.
3. Keep a breaking fixture per gate and covered spelling outside scanned paths. For Boundaries import past the edge of a folder three deep from outside it. For a new, changed or problematic gate, pair the targeted failure with an idiomatic passing fixture. In the check's test run, copy each fixture into place, verify rejection with the expected diagnostic or success with exit 0, then remove it. Prove CI-only fixtures such as UI properties in CI.
4. Commit and require builder check exit 0 on the branch head.

Return commands and evidence per step or `skip: <reason>`, head commit and check's last line, each quoted diagnostic with fix and changes needed outside config and fixtures.
