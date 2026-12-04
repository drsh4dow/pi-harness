# Coding standards

`bun run gates` holds every rule a tool can check, and `bun run check` runs it and then the tests. This file holds the layout, the gate behind each rule, and the rules that need judgment. The ledger `oxlint.config.ts` holds each rule that is off, with its reason, and each ban with its owner.

## Layout map

One runtime, so `src/` is the runtime directory and no `src/shared/` contract exists.

| Noun                        | Place                                                                  | Job                                                                     | Writer              | Imports                                                                 |
| --------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------- |
| Entry file                  | `src/index.ts`                                                         | starts the server with the registry                                     | none                | `src/registry.ts`, client edge files                                    |
| Registry                    | `src/registry.ts`                                                      | the route list, written by `bun tools/registry.ts` from the route files | none                | feature edge files                                                      |
| Feature                     | `src/features/<name>/`: <fill-features>                                | one owned folder of product work                                        | none                | its own files, edge files of features, `src/client/`, `src/primitives/` |
| Reserved file               | `src/features/<name>/route.ts`                                         | exports `routes`, which the feature's `index.ts` re-exports             | as a feature        | as a feature                                                            |
| Client `<fill-store-owner>` | `src/client/<fill-store-owner>/`                                       | the one writer of `<fill-store-file>`                                   | `<fill-store-file>` | its own files, client edge files, `src/primitives/`                     |
| Primitives                  | `src/primitives/`                                                      | knows no feature and no outside system, owns no state                   | none                | its own files                                                           |
| Edge file                   | `index.ts` in every folder of a feature, a client or `src/primitives/` | the one file outside code imports                                       | as its folder       | as its folder                                                           |
| Inner module                | any folder inside a feature, a client or `src/primitives/`             | a concept with its own `index.ts`                                       | as its parent       | its own files and what its parent may import                            |
| Tooling                     | `tools/`, `rules/`, root config files                                  | the gate scripts, the registry generator and `tools/gates.test.ts`      | none                | outside `src/`                                                          |

Cross folders with the `#src/*` subpath import and write the `.ts` extension, as in `import { routes } from "#src/registry.ts"`.

## Placement order

Place new or moved code by the first question that fits:

1. Does it know no feature and no outside system, and own no state? It goes in `src/primitives/`.
2. Does it write a durable value or know an outside system? It goes in `src/client/`, in the client that already owns that value or system.
3. Is it a concept with its own interface? It becomes its own module, with its tests inside.

The rest stays in its feature, and what callers use sits in its edge file.

## Folder rule

A file holds at most 5,000 tokens, counted as its bytes divided by 4, and a folder at most 20 entries. A file over the cap becomes a folder named for its concept, with what callers use in its `index.ts` and its parts placed by the placement order, never a suffixed sibling such as `store-utils.ts`. A folder over the cap groups its entries into such folders. A file stays whole past the cap only with an exception.

## Adding a feature

Add `src/features/<name>/route.ts` exporting `routes`, and `src/features/<name>/index.ts` holding `export { routes } from "./route.ts";`. Run `bun tools/registry.ts`. Never edit `src/registry.ts` by hand.

## Rules and their gates

| Rule                                                                                                                                  | Gate                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Code is formatted.                                                                                                                    | `oxfmt --check`                                                                                                                                                    |
| Every stable lint rule of the ceiling holds.                                                                                          | `oxlint`, ledger `oxlint.config.ts`                                                                                                                                |
| The code type-checks under the strictest compiler options.                                                                            | `oxlint` with `typeCheck`, as `typescript(TS…)` codes                                                                                                              |
| A file holds at most 5,000 tokens, counted as its bytes divided by 4.                                                                 | `sh tools/file-size.sh size-limits.txt`, whose message `<path> is <n> tokens, over the cap of <cap>` names the folder rule                                         |
| A folder holds at most 20 entries.                                                                                                    | `sh tools/width.sh size-limits.txt src`                                                                                                                            |
| `src/` holds only the rows of the map, each row imports only its Imports column, and outside code enters a folder through `index.ts`. | `depcruise src`, rules `folders-by-row`, `root-files`, `root-files-orphan`, `root-imports`, `feature-imports`, `client-imports`, `primitives-imports`, `edge-file` |
| Each API in the bans table belongs to its owner.                                                                                      | `bans` in `tools/bans.ts`, whose messages name the function to call                                                                                                |
| `import.meta.env` belongs to `src/client/<fill-config-owner>/`.                                                                       | `ast-grep scan --rule rules/no-import-meta-env.yml src`                                                                                                            |
| No comments in `src/`.                                                                                                                | `ast-grep scan --rule rules/no-comments.yml src`                                                                                                                   |
| The registry matches the reserved files.                                                                                              | `bun tools/registry.ts --check`                                                                                                                                    |
| An exception ends by its `until` date.                                                                                                | `sh tools/expiry.sh size-limits.txt oxlint.config.ts`                                                                                                              |
| Markdown lives only in the paths of `markdown-paths.txt`.                                                                             | `sh tools/markdown.sh markdown-paths.txt`                                                                                                                          |
| No import closes a cycle.                                                                                                             | `depcruise src`, rule `no-circular`                                                                                                                                |
| Each gate fails on its fixture with its message.                                                                                      | `tools/gates.test.ts` in `bun test`                                                                                                                                |

## Rules that need judgment

- Parse data where it crosses into the program with a schema, and trust the type inside.
- A new outside system or durable value gets its own client with a named function, and a ban in `tools/bans.ts` that names it.
- Tests assert what a caller sees through the program's interface or a client's.
- `React Hook "use"` on an Effect service means: get the service with `yield* <Service>` inside `Effect.gen`.
- An exception carries its reason and an `until` date at most 90 days out.
