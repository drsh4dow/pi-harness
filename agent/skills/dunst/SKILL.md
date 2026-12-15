---
name: dunst
description: Design, implement, refactor or review code in any repository. Use for feature placement, module boundaries, state ownership, interfaces, external integrations, invariants, resource limits and tests. Apply Dunst even when the project hasn't adopted it.
---

# Dunst

Make the safest change the easiest one to copy. Prioritize correctness and safety, then simplicity, changeability, agent efficiency and feedback speed.

Trace one request from entry to observable effect. Read the project's constraints and the nearest example. What mistake could the next contributor copy and still pass local checks? Remove that choice in the design, then enforce what remains with types or a gate that names the fix.

## Place the change

Use the first fit, even if the project uses different names:

1. Stateless and independent of features and external systems: `primitives/`.
2. Durable state or an external system: one owner in `client/<name>/`. Route every writer through it. Serialize reads and writes together when writes aren't atomic.
3. A concept with its own interface: a module with one public edge and tests beside it.
4. Other product behavior: `features/<name>/`. Prefer a discoverable file to a shared switch. Regenerate registries.

Import through public edges only. Keep runtimes isolated. Move affected callers and delete the obsolete path. Respect explicit contracts without copying poor precedents or migrating unrelated code.

## Hide the hard decision

Give callers an operation, not a protocol. If deleting a layer makes complexity disappear, inline it. If it spreads ordering, failure handling or policy across callers, put that logic behind the edge.

Validate external input. Assert internal invariants. Bound work and define what happens at exhaustion. Test observable outcomes through the interface, including interrupted writes, concurrent callers and cancellation where relevant.

For example, two endpoints need inventory. Replace both read/check/save sequences with one atomic `reserve(item, quantity)`. Race two requests for the last unit: one succeeds, one gets out-of-stock, and stock ends at zero. Neither handler knows how locking works.

In review, show the failing case and where the fix belongs. In implementation, run the checks and show which test catches the shortcut.

Consult the [architecture](framework/SPECIFICATION.md) for exact boundaries and gates, [philosophy](framework/PHILOSOPHY.md) for trade-offs and [glossary](framework/GLOSSARY.md) for terms. For suspected wrappers or duplication, use [shallow signals](framework/adoption/SHALLOW-SIGNALS.md) or the [copy scan](framework/adoption/COPY-SCAN.md).
