---
name: codebase-design
description: "Dunst's layout and deep-module words. Deciding where new or moved code goes, designing a module's interface or seam, or another skill needs these words."
user-invocable: false
---

# Codebase design

## The contributor model

Dunst derives from Dune, Lauren Tan's client framework for agents. Dune assumes each contributor arrives with a narrow prompt and a few nearby files. Such an agent will:

- "copy the nearest working pattern;"
- "edit the file already open;"
- "choose the shortest path that compiles;"
- "avoid deleting code whose callers are not visible;"
- "follow the requested implementation even when it conflicts with a system invariant."

Your change is the nearest pattern the next such agent copies. For each habit, ask what that agent writes beside your change, and shape the layout until the answer is the correct change. Dune's aim is "the locally obvious change the globally correct change."

## The five rules

1. "The conventional path requires fewer decisions than a shortcut."
2. "Forbidden dependencies fail mechanically."
3. "Every durable value has one obvious writer."
4. "New product work adds isolated files rather than branches in shared roots."
5. "Exceptions are narrow, explicit, and reviewed as architecture changes."

A durable value outlives the process, such as a file, a stored row, a setting or a label in another system.

Where a write is not atomic, such as a file rewritten in place, the value's client runs every read and write of it through one queue in call order, so no read sees a write half done. Dunstify's [sample store](../dunstify/templates/fixtures/typescript/sample/src/client/links-store/index.ts) is the pattern.

## The nouns

| Noun              | Place                                                         | Holds                                                                                               | May import                                                                        |
| ----------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Runtime directory | named for where its code runs                                 | everything that runs there                                                                          | its own files and `shared/`, never another runtime, "not even types"              |
| Contract          | `shared/`                                                     | types and schemas only                                                                              | `shared/`                                                                         |
| Feature           | `features/<name>/`                                            | one owned folder of product work                                                                    | its own files, the edge files of features, `client/` and `primitives/`, `shared/` |
| Reserved file     | inside a feature, such as `route.tsx`                         | a filename the stack discovers, so new work edits no shared registry                                | as its feature                                                                    |
| Client            | `client/<name>/`                                              | the one writer of each durable value and the adapter to each outside system, behind named functions | its own files, the edge files of other clients and `primitives/`, `shared/`       |
| Primitives        | `primitives/`                                                 | code that knows no feature and no outside system, and owns no state                                 | its own files                                                                     |
| Edge file         | `index.ts`, `mod.rs`, `__init__.py`                           | the one file of a folder that outside code may import, at every depth, type-only imports included   | as its folder                                                                     |
| Inner module      | any folder in a feature, a client or `primitives/`, any depth | a concept with its own edge file                                                                    | its own files and what its parent may import                                      |

A runtime's entry file imports edge files like any other code. A repo's own names for these nouns come from its layout map in `CODING_STANDARDS.md`, and Dune's slide tree is the worked example:

```text
electron-renderer/    runtime directory
	features/
	client/
	primitives/
electron-main/        runtime directory
	startup/
	notifications/
	update/
shared/               the contract, "shared types"
```

## Placement

The layout map decides where code goes. Without one, place new files by the order below, follow the nearest consistent convention where one exists, move no existing code, and say in one line of your reply that the map is missing.

Place any new or moved code by the first question that fits. This is the **placement order**:

1. Does it know no feature and no outside system, and own no state? It goes in `primitives/`.
2. Does it write a durable value or know an outside system? It goes in `client/`, in the client that already owns that value or system when one exists.
3. Is it a concept with its own interface? It becomes its own module, with its tests inside.

The rest stays in its feature, and what callers use sits in its edge file. Dunst, not Dune, sets the caps. A file holds at most 5,000 tokens, counted as its bytes divided by 4, and a folder at most 20 entries, counting the files and folders directly in it.

**The folder rule.** A file over the cap becomes a folder named for its concept, with what callers use in its edge file and its parts placed by the placement order, never a suffixed sibling such as `report-utils.ts`. A folder over the cap groups its entries into such folders, related features into a group with its own edge file, crowded tests into folders named for the behavior they exercise. A file stays whole past the cap only with an exception.

## Bans

An API that takes nuance to use well, such as an effect hook, a raw timer or a transport call, gets one owner in `client/` or `primitives/`. The owner wraps it in a named function, so the owner never imports a feature, and the ban's message names that function. When you need a banned API, call that function, and add it to the owner when it has none.

## Exceptions

An exception, such as a file over the cap or a rule off for one file, is narrow and explicit. It carries a reason, the user's approval and an expiry date, in the form [`gates.md`](../dunstify/references/gates.md) gives, and is reviewed as an architecture change. Without all three, follow the rule. A spelling whose only job is to pass a rule, such as `const oneNote = 1` for a magic number or `Bun.env` for a banned `process.env`, is a suppression. Name what the value means, or call the owner's function.

## Why lives in code

Say each reason with a name, a type, an assertion, a test or an issue. A choice that passes the ADR bar goes in an ADR, and a fact from outside the repo goes in the commit body. Leave an existing comment in place until the no-comments skill, which a root or an owner runs, moves its reason to one of those homes and deletes it.

## Deep modules

- **Module.** Anything with an interface and an implementation. Here, a folder and its edge file.
- **Interface.** Everything a caller must know: exports, types, invariants, errors and ordering.
- **Implementation.** The code behind the interface.
- **Depth.** How much behavior sits behind how small an interface. A shallow module's interface is nearly as large as its implementation.
- **Seam.** A place where behavior can change without an edit in place, such as an interface.
- **Adapter.** A concrete thing that fills a seam. A client is the adapter to its outside system.
- **Leverage.** What callers get per unit of interface they learn.
- **Locality.** What maintainers get when a change, a bug and its knowledge sit in one place.
- **The deletion test.** Imagine deleting the module. When its complexity vanishes, it only forwarded, so merge it into its callers. When the complexity reappears across its callers, it earns its place.
- **The interface is the test surface.** Tests assert outcomes through it and survive a new implementation. Once a deepened module has them, delete the old tests of the shallow modules it absorbed.
- **One adapter means a hypothetical seam, two mean a real one.** Keep a seam with one adapter inside the implementation, out of the interface. Give a seam a port in the interface once two adapters exist, such as production and test. A dependency with a local stand-in keeps its seam inside, with no port.
- **Test across the seam by the dependency's kind.** Test in-process code through the merged interface, and a dependency with a local stand-in, such as PGLite, with the stand-in. Your own remote service and a third-party service each get a port, with the production adapter in `client/` and an in-memory or mock adapter for tests.

Read [`SHALLOW-SIGNALS.md`](SHALLOW-SIGNALS.md) when you hunt shallow modules or draw the groups a wide folder splits into. Read [`COPY-SCAN.md`](COPY-SCAN.md) when logic may live in two modules, and give each real copy one home by the placement order.
