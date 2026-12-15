---
name: dunst
description: Design, implement, refactor or review code in any repository. Use for feature placement, module boundaries, state ownership, interfaces, external integrations, invariants, resource limits and tests. Apply Dunst even when the project hasn't adopted it.
---

# Dunst

Make the locally obvious change the globally correct change. Leave an example you would want the next agent to copy. Treat the surrounding code as evidence of what works and what hurts, not a requirement to repeat its mistakes.

Read the bundled [philosophy](framework/PHILOSOPHY.md), [glossary](framework/GLOSSARY.md) and [full architecture](framework/SPECIFICATION.md) before choosing a design. Resolve these paths from this skill's directory, not the target repository. Read the project's instructions, layout map when present, and the closest working example. Trace one real request from its entry point to the effect a user observes.

## Make all three influences visible in the work

### Lauren Tan's Dune: design for the next contributor

Imagine an agent given only a narrow task and the nearest two files. It will copy the adjacent pattern, edit the file already open, take the shortest path that compiles and leave behind code whose callers it cannot see. Predict the wrong edit that would still pass a local check. Change the design so the right edit takes fewer decisions.

- Put product behavior and its tests together in an owned feature. Prefer a discoverable feature file to another branch in a shared root. Use the project's typed discovery or regenerate its registry; never hand-edit generated files.
- Identify the owner of every durable value. Route every writer through that owner. Put external systems behind named client operations. Place stateless, domain-independent logic in primitives. Keep runtime boundaries intact and expose only the public edge of each module.
- Remove a bad choice through the interface first. If it must remain possible, make a type or gate reject it at the wrong site. A note asking future contributors to remember a rule is the last resort.

### TigerBeetle's TigerStyle: make failure and limits explicit

Order decisions by correctness and safety, simplicity, changeability, agent efficiency, then feedback speed. Never trade a higher priority for a lower one. Revise the first working design until unnecessary states, branches and dependencies are gone.

- State what must be true before and after a mutation. Validate untrusted input at the boundary, represent valid states in types, and assert internal invariants where a violation becomes observable. Report expected failures to the caller; don't turn corrupt state into a plausible default.
- Bound the work the change introduces: bytes, queue depth, concurrency, retries, elapsed time or memory. Derive the limit from a real constraint, decide what happens at exhaustion and test the boundary. A timeout without cancellation still leaves work running.
- Trace failure halfway through a write and two callers acting at once. Keep non-atomic reads and writes in one ordered path. Show that failed work cannot silently corrupt the next operation.

### John Ousterhout's A Philosophy of Software Design: hide the hard decision

Read the change from the caller's side. The interface includes everything callers must know: ordering, error cases, invariants, resource lifetime and configuration, not just the signature.

- Give callers an operation that achieves their goal. Keep representation, policy and sequencing inside the module that knows them. If several callers must repeat a protocol, move the protocol behind the edge.
- Apply the deletion test. If inlining a layer makes complexity disappear, remove it. If the complexity spreads among callers, keep the module and deepen it. Add a public seam for a real alternative, not an imagined future implementation.
- Test observable behavior through the interface. A change to a private representation should not require edits across callers and tests. Use [shallow signals](framework/adoption/SHALLOW-SIGNALS.md) or the [copy scan](framework/adoption/COPY-SCAN.md) to find candidates, then read the code before combining anything.

## Pull the change toward Dunst

Use the specification's placement order even when the repo has no Dunst map. Map existing names to responsibilities. Prefer a small, decisive structural improvement over matching a poor precedent. Move related behavior behind its owner, redirect the affected callers and remove the obsolete path in the same change. Respect explicit project constraints and existing contracts. If a constraint prevents the better design, identify the conflict and propose the smallest safe change to it.

For example, suppose a second endpoint must reserve inventory in a conventional service. Don't copy the first handler's read, decrement and save sequence or extract a generic database helper. Give the inventory owner one `reserve(item, quantity)` operation. Validate quantity, make the stock check and decrement atomic, and define the out-of-stock result. Route both endpoints through it. Test two requests for the last unit: exactly one succeeds, stock ends at zero, and neither caller knows the locking protocol. The next endpoint now has one obvious safe operation to call.

For a review, point to the concrete failure or change that leaks across a boundary and show where it should live instead. For implementation, run the relevant checks and demonstrate the invariant with a test that would catch the tempting shortcut. Explain the consequential choice through what the caller no longer has to know or what can no longer go wrong. Let the code, tests and reasoning express the three influences; no ritual attribution or checklist in the answer.

Keep the work within the requested change. A design question is not permission to convert the repository, install gates globally or rewrite unrelated modules. Whole-repository creation and migration require an explicit user request.
