# Harness code lives in src/ by Dune's names, and dependency-cruiser, lint bans and an ast-grep check hold it

Agents copy the nearest example and take the shortest path that compiles, so a layout rule that lives only in prose drifts. The dunstify skill asks for folder names that carry rules, one writer per durable value, and bans on APIs that take judgment.

So harness code lives under `src/` in folders whose names carry those rules, and gates hold them instead of prose. dependency-cruiser holds the import graph, lint bans hold the APIs that need an owner, and ast-grep holds what a lint cannot state. Entry files stay outside `src/`, where pi loads them by path.

## Considered options

- **Entrypoints, `features/` and `clients/`, held by a lint plugin of our own.** We did this, and dropped it. Its folder names carried no rules, and the plugin's rules were code a reviewer had to run to read. A dependency-cruiser config reads the resolved graph, type-only imports included, and its rules are data.

## Consequences

- dependency-cruiser cannot use TypeScript 7.0, so it parses with swc and prints a `missing-tsc-transpiler` warning.
