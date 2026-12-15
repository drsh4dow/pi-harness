# Philosophy

What mistake could someone copy from the nearest example and still pass every check?

If one importer retries forever, a warning in the design guide leaves that loop as the easiest example to copy. Give both importers one operation that limits attempts and reports failure. Test what happens at the limit. Delete the old loop.

## Ordered commitments

Higher priorities win:

1. **Correctness and safety.** Validate inputs at the boundary. Give each stored value one owner. State what must hold before and after writes. Bound work and define recovery.
2. **Simplicity.** Revisit the first working design. Remove unnecessary states, dependencies and layers unless deletion spreads complexity across callers.
3. **Changeability.** Keep code that changes together behind a small interface. Hide ordering, storage and error handling. Test observable behavior.
4. **Agent efficiency.** Keep files, listings and examples small. Make the right change easier to copy than the shortcut.
5. **Fast feedback.** Run core checks cheapest first with one command. Move expensive supplemental checks to CI rather than weakening them.

## How to enforce a decision

Remove the bad choice first. Restrict access with visibility, types or static checks before relying on runtime checks. Name the owner, replacement or command in the rejection. Reserve prose and review for judgment calls.

## What carries across languages

Port the [specification](SPECIFICATION.md)'s invariants, start with its defaults and choose native tools. For example:

- **Principle:** keep change local.
- **Portable invariant:** import through public interfaces, even for types.
- **Testable policy:** cap files at 5,000 tokens.
- **Implementation:** enforce boundaries with compiler visibility and dependency checks.
- **Adoption:** capture behavior, block new violations and reduce old ones to zero.

Measure product behavior separately from rule compliance. Compare alternatives for thresholds, comment bans, lints and diagnostics without silently relaxing the rule under test.
