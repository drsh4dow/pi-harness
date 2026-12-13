---
name: architect
description: Sketch types, signatures and module structure before code. Use for a one-way-door shape (a schema, a wire format, or an interface another slice builds on), or when asked to architect a change.
for: [root, owner]
---

# Architect

Before writing code, read the glossary entries that cover the area and use the **how** and **why** skills to understand how it works and why it was built that way, then trace every system the change touches. Sketch two different shapes for it (types, signatures, module boundaries) in the glossary's terms, and pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat. When you delegate the sketch, start a leaf on `architect`.

When the pick is costly to reverse and no cheap prototype or benchmark separates the shapes, run the **arena** skill instead of sketching alone.

Before implementation, have a leaf on `lead` with `instructionsFile: ~/.pi/agent/instructions/dispute.md` dispute the sketch, and apply what you accept.

Build to the settled pick. Where the code shows a smaller shape that meets the same acceptance criteria, build that and say what the sketch got wrong. A root that hands the shape to an owner writes it to a file holding two heading lines: `## Synthesis decision` and `## Dispute resolution`. The first names the pick and why it beat the other shape. The second records what you accepted from the dispute. Pass that path as the `delegate` tool's `design`. The `delegate` tool refuses a sketch path missing either heading. An owner hands each part of the build to a leaf.
