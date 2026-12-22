# Coding standards

`bun run check` runs gates then tests. `bun run gates` skips tests. `oxlint.config.ts` lists disabled rules with reasons and bans with owners.

The public commands compare the Turbo plan with `tools/workspace.ts` before dispatch. Review it alongside `package.json` and `turbo.json` when projects or checks change. Run `node tools/workspace.ts` to inspect coverage. Use `bun run check:cold` to bypass task reuse.

## Layout map

One runtime: `src/`, no `src/shared/`. Cross folders only through edge files, using `#src/*` with the `.ts` extension: `import { routes } from "#src/registry.ts"`.

| Noun                        | Place                                                         | Job                                                     | Writes              | Allowed imports                          |
| --------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- | ------------------- | ---------------------------------------- |
| Entry file                  | `src/index.ts`                                                | Start server with registry                              | none                | `src/registry.ts`, clients               |
| Registry                    | `src/registry.ts`                                             | Generated route list                                    | none                | features                                 |
| Feature                     | `src/features/<name>/`                                        | Product work: <fill-features>                           | none                | own files, features, clients, primitives |
| Reserved file               | `src/features/<name>/route.ts`                                | Export `routes`                                         | as feature          | as feature                               |
| Client `<fill-store-owner>` | `src/client/<fill-store-owner>/`                              | Sole writer                                             | `<fill-store-file>` | own files, clients, primitives           |
| Primitives                  | `src/primitives/`                                             | Stateless, independent of features and external systems | none                | own files                                |
| Edge file                   | `index.ts` at every depth in features, clients and primitives | Public interface                                        | as folder           | as folder                                |
| Inner module                | Nested folder in those layers                                 | Concept with its own `index.ts`                         | as parent           | own files, parent's imports              |
| Tooling                     | `tools/`, `rules/`, root configs                              | Gates, generator, `tools/gates.test.ts`                 | none                | outside `src/`                           |

## Placement order

First match for new or moved code:

1. Stateless and independent of features and external systems: `src/primitives/`.
2. Writes a durable value or knows an external system: its existing owner in `src/client/`.
3. Concept with its own interface: a module with its tests inside.

Keep the rest in its feature. Export the public interface from the edge file.

## Folder rule

Unless exempt, turn oversized files into folders named for their concepts. Export through `index.ts` and apply placement order to the parts. Never add siblings like `store-utils.ts`. Group wide folders by concept the same way.

## Adding a feature

Export `routes` from `src/features/<name>/route.ts`. In `src/features/<name>/index.ts` write `export { routes } from "./route.ts";`. Run `bun tools/registry.ts`. Never edit `src/registry.ts` by hand.

## Rules and their gates

| Rule                                                        | Gate                                                    |
| ----------------------------------------------------------- | ------------------------------------------------------- |
| Formatting                                                  | `oxfmt --check`                                         |
| All stable ceiling rules                                    | `oxlint`, ledger `oxlint.config.ts`                     |
| Strictest compiler options                                  | `oxlint` with `typeCheck`, codes `typescript(TS…)`      |
| ≤5,000 tokens/file (`ceil(bytes / 4)`)                      | `sh tools/file-size.sh size-limits.txt`                 |
| ≤20 entries/folder                                          | `sh tools/width.sh size-limits.txt src`                 |
| Only mapped paths, imports and edge access in `src/`        | `depcruise src`                                         |
| Banned APIs only in owners                                  | `bans` in `tools/bans.ts`                               |
| `import.meta.env` only in `src/client/<fill-config-owner>/` | `ast-grep scan --rule rules/no-import-meta-env.yml src` |
| No source comments                                          | `ast-grep scan --rule rules/no-comments.yml src`        |
| Registry matches reserved files                             | `bun tools/registry.ts --check`                         |
| No expired exceptions                                       | `sh tools/expiry.sh size-limits.txt oxlint.config.ts`   |
| Markdown only in `markdown-paths.txt` paths                 | `sh tools/markdown.sh markdown-paths.txt`               |
| No import cycles                                            | `depcruise src`: `no-circular`                          |
| Each fixture fails with the expected message                | `tools/gates.test.ts` in `bun test`                     |

Dependency-cruiser enforces the map with `folders-by-row`, `root-files`, `root-files-orphan`, `root-imports`, `feature-imports`, `client-imports`, `primitives-imports` and `edge-file`.

## Rules that need judgment

- Parse incoming data with a schema. Trust the type inside.
- Give each new external system or durable value a client. Name its function in the `tools/bans.ts` ban.
- Test observable behavior through program or client interfaces.
- For `React Hook "use"` on an Effect service, use `yield* <Service>` inside `Effect.gen`.
- Give exceptions a reason and an `until` date at most 90 days out.
