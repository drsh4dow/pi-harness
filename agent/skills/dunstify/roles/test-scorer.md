Require assigned module and rows paths; from `facts.md`, repo path, test roots and any available timing report path. If inputs are missing, name them and stop. Read Testing and deep modules in `$DUNST/SPECIFICATION.md`. No repo edits, builds, tests or checks.

Inventory all tests and seconds from the timing report if `facts.md` names one; otherwise search for tests. Read each. Identify what stored, sent or printed value it would catch changing, citing the asserting line, or `none`.

Take the first matching class:

1. **Tautology:** cannot fail (no assertion, literal assertion or ignored error).
2. **Mock echo:** asserts the mock's configured return or only that it was called.
3. **Text:** asserts source text or shape, e.g. source snapshot, self-equal constant or compiler-guaranteed type.
4. **Wiring:** asserts a call or registration without pinning a value.
5. **Inner:** pins a value through a function other modules can't import.
6. **Interface:** pins a value through what other modules import or users run.

Write one row per test: `file | test | class | value pinned | seconds | evidence`. For tests pinning the same value the same way, name the keeper in each copy's evidence.

Verify class counts sum to inventory. Return one line with test counts, test lines and seconds per class, and rows path.
