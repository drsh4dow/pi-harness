# Philosophy

Make the locally obvious change the globally correct change.

## Agent-first by design

Assume the next contributor sees a narrow task and two nearby files. They copy the closest example, edit the file already open and take the shortest path that passes. They may leave dead code when callers are hard to find, or follow the request even when it breaks a system invariant.

Design for that reader. A second feature should point to one clear example, one place for its behavior and one way to reach each effect. Remove obsolete paths in the same change. Each surviving workaround is another example to copy.

## Ordered commitments

When goals conflict, the higher one wins.

1. **Correctness and safety.** Validate inputs at the boundary. State what must hold before and after a write. Give each durable value one owner. Bound work and define how callers recover when a limit is reached.
2. **Simplicity.** Revise the first working design. Remove unnecessary states, dependencies and forwarding layers. Keep a module when deleting it would spread its complexity among callers.
3. **Changeability.** Keep code that changes together in one place. Hide ordering, storage and error handling behind a small interface. Test what callers observe so private changes stay private.
4. **Agent efficiency.** Keep examples, files and directory listings small enough to read. Make the right change require fewer decisions than a shortcut.
5. **Fast feedback.** Run core checks from one command, cheapest first. Move expensive supplemental checks to CI rather than weakening them.

## How to enforce a decision

First remove the bad choice. If two callers can race to sell the last item, give them one atomic reservation operation. A rule telling each caller to lock correctly leaves every new caller a chance to forget.

When a choice must remain available to an owner, restrict it mechanically. Use visibility, types or static checks before runtime checks. A rejection should identify the owner, replacement operation or command that fixes it. Rely on prose or review only for judgments a check cannot make.

## Five layers of the framework

Keep the reason for a rule separate from the current way to enforce it:

- **Principle:** keep change local.
- **Portable invariant:** callers import a module only through its public edge, even for types.
- **Testable policy:** limit files to 5,000 tokens so readers can inspect a concept in one sitting.
- **Implementation:** use the language's visibility rules and dependency checks.
- **Adoption:** pin observable behavior and ratchet existing violations down to zero.

A port preserves the [specification](SPECIFICATION.md)'s invariants, starts with its default policies and chooses native tools. See the [glossary](GLOSSARY.md) for terms.

## Implemented versus open research

A gate can improve conformance without improving product correctness. Measure both. Treat thresholds, comment bans, lint ceilings and diagnostic wording as hypotheses. Compare alternatives explicitly; never silently relax the contract under test.

The experiments guide describes the protocol. The live studies report observed outcomes and the hypothesis inventory lists open questions.
