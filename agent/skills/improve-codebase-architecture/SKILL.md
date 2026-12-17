---
name: improve-codebase-architecture
description: Find shallow modules, compare changes in an offline HTML report and explore the user's pick.
disable-model-invocation: true
---

Keep the checkout read-only throughout. The only write is one temporary report.

1. Scan the requested area. Without a scope, start with paths that change together in recent commits. Read existing terms using [glossary lookup](../domain-modeling/GLOSSARY-FORMAT.md). Never run domain-modeling or edit definitions.
2. Trace a change from callers through implementation and tests. Look for rules duplicated across callers or tests that must reconstruct internal wiring. Apply [Dunst's deletion test](../dunst/framework/SPECIFICATION.md#deep-modules-locality-and-the-deletion-test): mentally inline the module. If complexity disappears, consider merging it. If complexity spreads to callers, keep it.
3. Read [HTML-REPORT.md](HTML-REPORT.md) and write the static report. Return its absolute path without opening a browser. If there are candidates, ask which to explore and wait.
4. Only after a pick, follow [grilling](../grilling/SKILL.md) on constraints, responsibilities and behavior to preserve. Hand the agreed direction to [architect](../architect/SKILL.md) for unresolved design or [Refactoring](../../pstack/playbooks/refactoring.md) for the change. Stop before implementation.
