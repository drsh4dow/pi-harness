---
name: dunst
description: Design, implement, refactor or review code in any repository. Use for feature placement, module boundaries, state ownership, interfaces, external integrations, invariants, resource limits and tests, even without prior Dunst adoption.
---

# Dunst

Prioritize correctness and safety, then simplicity, changeability, agent efficiency and feedback speed.

Read the project's constraints and nearest example. Trace one request from entry to observable effect. What mistake could the next contributor copy and still pass local checks? Design out the shortcut, then enforce what remains with types or a gate that names the fix.

## Place the change

Use project names. Take the first match:

1. Stateless, independent of features and external systems: `primitives/`.
2. Durable state or external system: one owner in `client/<name>/`. Route every writer through it. Serialize reads and writes together for non-atomic writes.
3. Concept with its own interface: a module with one public entry point (edge) and adjacent tests.
4. Other product behavior: `features/<name>/`. Prefer discoverable files to shared switches. Regenerate registries.

Import only through public edges. Isolate runtimes. Move affected callers and delete obsolete paths. Honor explicit contracts without copying poor precedents or migrating unrelated code.

## Hide the hard decision

Give callers an operation, not a protocol. Inline layers whose complexity disappears. Keep ordering, failure handling and policy behind the edge if inlining would spread them across callers.

Validate external input. Assert internal invariants. Bound work and define what happens at the limit. Test observable outcomes through the interface, including interrupted writes, concurrency and cancellation where relevant.

For example, replace two endpoints' stock checks and writes with one atomic `inventory.reserve(item, quantity)`. Race two requests for the last unit: one succeeds, one gets "out of stock" and zero remain.

In review, show the failing case and where to fix it. In implementation, run checks and show which test catches the shortcut.

See [architecture and gates](framework/SPECIFICATION.md), [trade-offs](framework/PHILOSOPHY.md) and [terms](framework/GLOSSARY.md). Investigate wrappers with [shallow signals](framework/adoption/SHALLOW-SIGNALS.md) and duplication with the [copy scan](framework/adoption/COPY-SCAN.md).
