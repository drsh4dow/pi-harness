# Coding standards

The pi harness, built on pi and Herdr-Core. This repo is also pi's live config folder, `~/.pi`, so `.gitignore` is an allowlist for `agent/`.

`bun run gates` runs every gate in the table below in parallel, and `bun run check` adds the tests. The ledger `oxlint.config.ts` holds each rule that is off, narrowed or exempt, with its reason, and each exemption's `until` date. `devtools/gates/bans.ts` holds the oxlint bans with their owners, and `devtools/ast-grep/rules/` the rest.

## Layout map

One runtime, the bun process that pi and the bin commands run in, so `src/` is the runtime directory and no `src/shared/` contract exists. pi loads entry files by path, so they stay outside `src/`. `bun run boundaries` holds what each noun may import. Cross folders with the `#src/*` and `#devtools/*` subpath imports.

- **Entry file, extension.** `agent/extensions/<name>/index.ts` wires one feature into pi, which discovers the folder, with one call such as `feature(pi)` or `feature(process.env)(pi)`. Imports `#src/features/<name>/index.ts`.
- **Entry file, command.** The shim `agent/bin/<name>` and its entry `agent/bin/cmd/<name>.ts` wire one feature into argv. Imports feature and client edge files.
- **Feature.** `src/features/<name>/`, 19 folders with the groups `src/features/agy/` and `src/features/publish/`, holds one piece of harness behavior behind `index.ts`. Imports its own files, edge files of features, `src/client/` and `src/primitives/`.
- **Client.** `src/client/<name>/`, 14 folders, is the adapter to one outside system and the one writer of a durable value. Imports its own files, edge files of other clients and `src/primitives/`.
- **Primitives.** `src/primitives/`, `eventually.ts` and `frontmatter.ts`, knows no feature and owns no state. Imports its own files.
- **Inner module.** Any folder inside a feature, a client or `devtools/<name>/` holds a concept with its own `index.ts`. Imports its own files and what its parent may import.
- **Dev tools.** `devtools/<name>/` holds the scenario driver, the gates and reports, with the harness helpers in `devtools/harness/` and the shared test fixtures `scratchFolder`, `assistantReply` and `fakeHc` in `devtools/testing/`. The five shell scripts that `package.json` runs, such as `devtools/test.sh`, sit directly in `devtools/`. Imports `#devtools/<other>/index.ts` and the edge files of `src/`.
- **Test code.** `*.test.ts`, `*.fixture.ts` and `*.scenario.ts` files sit beside their subject. `devtools/driver/run-all.ts` finds each `*.scenario.ts` under `src/` with `Bun.Glob`, and runs a `*.live.scenario.ts` one only with `--live`.

`herdr/`, and the `scripts/`, `templates/` and `cli/` folders shipped inside skills and playbooks, are outside the map.

## Placement order

Place new or moved code by the first question that fits:

1. Does it know no feature and no outside system, and own no state? It goes to `src/primitives/`.
2. Does it write a durable value or know an outside system? It goes to `src/client/`, in the client that already owns that value or system.
3. Is it a concept with its own interface? It becomes an inner module, with its tests inside.
4. Is the file one concept that the user granted an exception? It stays whole.

What is left is what the callers use, and it stays in `index.ts`.

## Exemplars

Copy the exemplar of the noun you add:

- **Pi extension feature.** `src/features/cost/`.
- **CLI command feature.** `src/features/diff-size/`.
- **Effect service client.** `src/client/terminals/herdr-app/`.
- **Client that stores files.** `src/client/web-cache/`.
- **Module that rewrites another program's settings file.** `src/client/agy/settings.ts`.
- **Extension entry file.** `agent/extensions/compaction/index.ts` passes the environment, and `agent/extensions/cache/index.ts` passes only `pi`.
- **Command entry file.** `agent/bin/cmd/check.ts`, with its shim `agent/bin/check`.
- **Primitive.** `src/primitives/eventually.ts`.
- **Driver scenario.** `src/features/owned-work/ledger/continuation/continue.scenario.ts`.
- **Dev tool.** `devtools/usage/`.

## Folder rule

A file holds at most 5,000 tokens, counted as its bytes divided by 4, and a folder at most 20 entries. A file over its cap becomes a folder named for its concept. What its callers use moves to the folder's `index.ts`, and its parts become modules inside. It never becomes a suffixed sibling such as `report-utils.ts`. A folder over its cap groups its files into such folders, one per concept. The tests of an `index.ts` count like any other file, and when they crowd the folder they go into folders named for the behavior they exercise.

## Clients

These clients hold one outside system each:

- **Client group.** `src/client/<group>/` (`pi`, `terminals`, `providers`, `github`) holds related clients as inner modules behind one `index.ts`.
- **Pi host.** `src/client/pi/host/` is the one place that runs an Effect.
- **Git.** `src/client/git/` runs git with the caller's repository variables, such as `GIT_DIR`, dropped.
- **Child process.** `src/client/child-process/` runs a command for its stdout, for the git, gh and agy clients and the agy plugin's `agy-prompt` call, or hands it the caller's terminal, for the `git` and `gh` wrappers in `agent/bin/` and the delegate that ow-spawn runs.
- **Files.** `src/client/files/` writes a file whole through a temp file and a rename, for every client that stores files.
- **Line socket.** `src/client/line-socket/` sends one line to a Unix socket and streams back the lines of its reply, for the pi control socket and hc.
- **Agy.** `src/client/agy/` holds what a harness session of the Antigravity CLI is made of: its env variables, agents and tools, harness settings, launch flags, hook wire types and plugin install.

## Durable values

Each durable value has one writer. A new file, store or label gets its folder in `src/client/` before a feature writes it, every writer calls that client, and a ban in `devtools/gates/bans.ts` names it.

- **pi session files.** pi, with one feature per custom entry type (state-folder, cache, usage, owned-work). Branched sessions go through `src/client/pi/sessions/`.
- **hc terminal labels.** `src/client/terminals/hc/`, with one feature per key (`pi.context` loaded, `pi.cost` cost, `pi.state` state-folder, `ow.group` owned-work and ow-spawn, `herdr.space` owned-work).
- **The default model in `agent/settings.json`.** pi, through `setModel`, called only from claude-accounts.
- **git objects and fetches.** `src/client/git/`.
- **GitHub merges.** `src/client/github/gh/`.
- **Verdicts, check receipts and queues, the web cache.** `src/client/github/verdicts/`, `src/client/checks/`, `src/client/web-cache/`.
- **The installed agy plugin, `~/.gemini/config/plugins/pi-harness/`.** `src/client/agy/`, through `agy plugin install`.
- **The harness settings in agy's settings file, `~/.gemini/antigravity-cli/settings.json`.** `src/client/agy/`. agy writes the file's other keys.
- **Delegate staged files, the reply file, systemd units, hc terminals, the heartbeat log.** `src/client/pi/cli/`, `src/client/pi/sessions/`, `src/client/terminals/systemd/`, `src/client/terminals/hc/`, `src/client/terminals/heartbeat/`.
- **An agy delegate's log, `<id>.agy.log` beside its child session.** agy, through the `--log-file` flag that `src/client/agy/` builds.
- **The model list of agy sessions, `<agent folder>/antigravity/catalog.json`.** The `pi-antigravity-acp` package.
- **Driver run folders, the prompt capture `<repo>/system-prompts.md`.** `devtools/driver/`, `devtools/prompts/`.
- **The agy hook bundle `<agent folder>/build/cmd/agy-hook.js` with its bytecode `agy-hook.js.jsc`, the held-event store `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/<conversationId>/held/`, and the skill mask `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/skill-mask/`.** `src/client/agy/`.

## Registries

These registries stay, since each is a selection, or a tool fails on a missing entry:

- `childExtensions` in `src/features/owned-work/child.ts` picks the extensions delegates load.
- `knip.jsonc` entries and the default-export exemption in `oxlint.config.ts` list the files pi loads by path.
- A new top-level source folder goes in every source-root list, and `devtools/gates/roots.test.ts` names each list missing it.

## Rules and their gates

A fix of "its message" means the gate's failure text names the fix.

| Rule                                                                                      | Gate                                                                   | Fix                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code is formatted.                                                                        | `fmt:check`, `oxfmt --check`                                           | `bun run fmt`                                                                                                                                                              |
| An exception ends by its `until` date.                                                    | `expiry`, `devtools/expiry.sh`                                         | its message                                                                                                                                                                |
| Markdown lives only in the paths of `markdown-paths.txt`.                                 | `markdown`, `devtools/markdown.sh`                                     | its message                                                                                                                                                                |
| The prompt case registry matches `devtools/cases/cases/`.                                 | `registry`, `devtools/gates/registry.ts --check`                       | its message                                                                                                                                                                |
| A file holds at most 5,000 tokens, and a folder at most 20 entries.                       | `file-size`, `devtools/file-size.sh`, and `width`, `devtools/width.sh` | its message                                                                                                                                                                |
| Nothing is unused.                                                                        | `knip`                                                                 | delete the file, export, type or dependency, or unexport it                                                                                                                |
| Every lint rule of the ceiling holds, and the code type-checks.                           | `lint`, `oxlint` with `typeCheck`                                      | the rule's help. A `typescript(TS...)` code means fix the type. `React Hook "use"` on an Effect service means get the service with `yield* <Service>` inside `Effect.gen`. |
| Each banned API belongs to its owner.                                                     | `lint`, `devtools/gates/bans.ts`, and `sg`, `devtools/ast-grep/rules/` | its message                                                                                                                                                                |
| Imports follow the layout map, enter a folder through its `index.ts`, and close no cycle. | `boundaries`, `depcruise` with `.dependency-cruiser.json`              | its message                                                                                                                                                                |
| The source-root lists stay in sync.                                                       | `test`, `devtools/gates/roots.test.ts`                                 | add the root to the list the failing test names                                                                                                                            |
| Each gate fails on its fixture with its message.                                          | `test`, `devtools/gates/*.test.ts`                                     | the failing test                                                                                                                                                           |

A new gate gets a fixture test beside those of its kind in `devtools/gates/`, which share the helpers in `scratch.fixture.ts`.

## Rules that need judgment

### Code

- **A gate that fails caught something.** Fix the code. A rule goes off only with the user's approval, or when files prove that no spelling satisfies it and another rule together. When a rule is wrong for this repo, such as an Effect or pi idiom it rejects, take it to the user with what it flags and your pick. An approved off goes in `oxlint.config.ts` with its reason, and the idiom joins `devtools/oxlint/fixtures/effect-pi-idioms.ts`. An exception, an `approvedExemptions` entry or a line in `size-limits.txt`, carries its reason and an `until` date.

### Tests

- **A test shares no fixed path, port or process with another file.** Test files run in parallel workers.
- **A fact about the harness at runtime needs a scenario.** Prove it with a `*.scenario.ts` run by the driver, as `.pi/skills/verify-pi-harness/references/driver.md` describes, not with a unit test or a reading of the code. For what a whole root run does under a prompt, follow `.pi/skills/verify-pi-harness/SKILL.md`.

### Prompt files

Markdown and everything that reaches the system prompt is code. Delete dead prose.

- **The harness itself follows pi's docs.** Before you change an extension, `SYSTEM.md`, a role file or a principle, read `node_modules/@earendil-works/pi-coding-agent/README.md` and its `docs/` and `examples/`.
- **Prompt changes get a look at the result.** After changing `SYSTEM.md`, a role file, a principle, an extension's prompt guidelines or a file in `agent/instructions/`, capture the prompts as `.pi/skills/verify-pi-harness/features/prompts.md` describes.
- **A prompt change starts with its prompt case.** Before you word a change to a prompt file, write the prompt case it must pass in its area's file in `devtools/cases/cases/`, such as `roles.ts`, and see it fail. Word the change until `bun run cases --base main <prompt-file>` shows that case pass and its controls, the core cases on that file, unchanged. A run that selects 0 cases succeeds. Keep the case in the core only if it guards a behavior no code enforces: publishing, the delegation boundary, autonomy, model routing, check cadence, assert or parse, or task scope. Remove any other case before merge. A cut is proven the other way. The cases that hold its file answer the same with the sentence and without it.
- **A prompt file states its rules without naming an outside style guide.** Naming Tiger Style made agents apply rules this repo does not hold.
- **A prompt file names a model by its alias.** A skill, playbook, role or instructions file names an alias from `src/features/owned-work/models.ts`, never a model id.
- **A read-only profile says so in words too.** `readonly: true` drops only the `edit` and `write` tools and bash still writes, so its instructions tell the delegate to edit nothing.

### Vendored code, patches and Herdr

- **Vendored code keeps its upstream.** `devtools/oxlint/anti-slop/` changes only by rerunning the upstream install script its `UPSTREAM.md` names, at the commit it records.
- **A dependency patch changes only through `bun patch`.** Run `bun patch <name>@<version>`, edit the package under `node_modules/`, then run `bun patch --commit node_modules/<name>`, which rewrites `patches/` and `patchedDependencies`.
- **Herdr-App and Herdr-Core** follow `~/.config/herdr-app/AGENTS.md`. Read it before you change them.
