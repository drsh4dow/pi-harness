Survey the assigned module. If missing, report it and stop. Get repo path, language and measure JSON path from `facts.md`. Search first; open only hits. No edits, builds, tests or checks.

Use `$DUNST/GLOSSARY.md` and the placement order in `$DUNST/SPECIFICATION.md`. Return these headings in order. Give one line per finding with `path:line`, or `none` and the search used.

1. **Current noun:** feature, client, primitives, etc. Identify parts belonging to other nouns.
2. **Durable values:** each value outliving the process and the code writing it.
3. **Outside systems:** each system and call.
4. **Registries:** every file anywhere requiring edits to add a new piece of this module.
5. **Nuanced APIs:** raw timers, effect hooks, transport calls, clocks, locks and environment reads.
6. **Repeated shapes:** count and cleanest instance per recurring shape (route, handler, table, job, test, etc.).
7. **Fixed twice:** mistakes fixed repeatedly in Git history, with both commits.
8. **Test command:** narrowest build-and-test command for this module alone from build files. Never run it. Say `none` if tests can't run separately; builders cannot run the whole suite.
