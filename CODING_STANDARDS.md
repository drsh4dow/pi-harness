# Coding standards

The pi harness, built on pi and Herdr-Core. This repo is also pi's live config folder, `~/.pi`, so `.gitignore` is an allowlist for `agent/`.

`bun run gates` runs the native gates in parallel. `bun run check` runs the same gates, then `devtools/test.sh` only if they pass. The ledger `oxlint.config.ts` holds each rule that is off, narrowed or exempt, with its reason, and each exemption's `until` date. `devtools/gates/bans.ts` holds the oxlint bans with their owners, and `devtools/ast-grep/rules/` the rest.

Both commands run `node devtools/workspace/index.ts` first. It checks Git-visible manifests, gate scripts and the resolved Nx graph against `devtools/workspace/contract.ts`. The harness is one project; the manifests shipped in skills are not projects. Review the contract when a manifest, command, prerequisite or cache policy changes. Run the verifier without arguments to check coverage alone. Direct native scripts and raw Nx commands skip verification.

Nx runs locally with no daemon, Cloud or analytics. The wrappers disable Nx's native binary file cache, not its task cache. The harness opts out of outer check receipts so they cannot skip verification. Only `boundaries` can reuse a local result. Leave cache paths unset for sharing between trusted worktrees and clones of the same repository. A boundary check that sees its inputs change fails instead of caching a pass. Run `NX_SKIP_NX_CACHE=true bun run gates` for a cold comparison.

`devtools/boundaries.sh` hashes the actual source roots (even ignored files), install, patches, manifest, lock, configs, platform and runtimes. Before dispatch, `devtools/workspace/closure.ts` uses dependency-cruiser without validation to include resolved import paths in `PI_BOUNDARY_INPUTS`. An import the gate would follow outside those roots, unreviewed resolver settings or a failed fingerprint runs cold. The target rejects a missing SWC parser or empty graph even when dependency-cruiser exits zero. Keep the inputs and the independent contract current when changing what the tool reads. Lint and ast-grep remain uncached: their file selection also depends on Git excludes or parent ignore files.

## Layout map

pi runs extensions in its Node process and the `agent/bin/` commands run under bun. Both load the one runtime directory `src/`, so it uses no `Bun` API, and no `src/shared/` contract exists. pi loads entry files by path, so they stay outside `src/`. `bun run boundaries` holds what each noun may import. Cross folders with the `#src/*` and `#devtools/*` subpath imports.

- **Entry file, extension.** `agent/extensions/<name>/index.ts` wires one feature into pi, which discovers the folder, with one call such as `feature(pi)` or `feature(process.env)(pi)`. Imports `#src/features/<name>/index.ts`.
- **Entry file, command.** The shim `agent/bin/<name>` and its entry `agent/bin/cmd/<name>.ts` wire one feature into argv. Imports feature and client edge files.
- **Feature.** `src/features/<name>/`, with the groups `src/features/agy/` and `src/features/publish/`, holds one piece of harness behavior behind `index.ts`. Imports its own files, edge files of features, `src/client/` and `src/primitives/`.
- **Client.** `src/client/<name>/` is the adapter to one outside system and the one writer of a durable value. Imports its own files, edge files of other clients and `src/primitives/`.
- **Primitives.** `src/primitives/`, such as `eventually.ts` and `hash.ts`, knows no feature and owns no state. Imports its own files.
- **Inner module.** Any folder inside a feature, a client or `devtools/<name>/` holds a concept with its own `index.ts`. Imports its own files and what its parent may import.
- **Dev tools.** `devtools/<name>/` holds the scenario driver, the gates and reports, with the harness helpers in `devtools/harness/` and the shared test helpers and fakes, such as `scratchFolder`, `spawned` and `fakeHc`, in `devtools/testing/`. A standalone dev tool runs with `bun devtools/<name>/index.ts` and needs no `package.json` script unless asked. The shell scripts that `package.json` runs, such as `devtools/test.sh`, sit directly in `devtools/`. Imports `#devtools/<other>/index.ts` and the edge files of `src/`.
- **Test code.** `*.test.ts`, `*.fixture.ts` and `*.scenario.ts` files sit beside their subject. `devtools/driver/run-all.ts` finds each `*.scenario.ts` under `src/` with `Bun.Glob`, and runs a `*.live.scenario.ts` one only with `--live`.

`herdr/`, and the `scripts/`, `templates/` and `cli/` folders shipped inside skills, are outside the map.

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
- **Child process.** `src/client/child-process/` runs a command for its stdout, for the git and gh clients and `antigravityUsage`, or hands it the caller's terminal, for the `git` and `gh` wrappers in `agent/bin/`.
- **Files.** `src/client/files/` writes a file whole through a temp file and a rename, for every client that stores files.
- **Line socket.** `src/client/line-socket/` sends one line to a Unix socket and streams back the lines of its reply, for hc and the control socket.
- **Control socket.** `src/client/control-socket/` binds root and ACP worker sockets and sends `ow` requests and workers' internal `check_fast` requests. It imports no pi package, so `agent/bin/ow` starts without loading `pi-coding-agent`.
- **Agy.** `src/client/agy/` adapts `agy` and `pi-antigravity-acp`. It reads the session from the environment, builds ACP launches, decodes hooks and writes the plugin, skill mask and offer receipts. The `agy` ban in `devtools/gates/bans.ts` keeps the package out of other runtime code.

## Durable values

Each durable value has one writer. A dedicated file or store lives in its own `src/client/<name>/` folder, and every writer calls that client. The `store` ban in `devtools/gates/bans.ts` fails runtime code outside `src/client/` that reads or writes disk through `node:fs`, `effect/FileSystem`, `Bun.file` or `Bun.write`, so such a store needs no entry here. The list below names only the values whose owner `ls src/client/` does not show: shared stores, and values another program writes.

- **pi session files.** pi, with one feature per custom entry type (state-folder, cache, usage, owned-work). Branched sessions go through `src/client/pi/sessions/`.
- **hc terminal labels.** `src/client/terminals/hc/`, with one feature per key (`pi.context` loaded, `pi.cost` cost, `pi.state` state-folder, `ow.group` owned-work, `herdr.space` owned-work).
- **The default model in `agent/settings.json`.** pi, through `setModel`, called only from claude-accounts.
- **The gemini dir, `<cacheHome>/pi-agent/agy/gemini`.** agy, except `config/plugins/pi-harness/`, which `src/client/agy/` writes.
- **ACP logs.** agy writes `<session id>.agy.log` beside the root or worker session via `--log-file` from `src/client/agy/`. Unsaved roots use `<cacheHome>/pi-agent/agy/root/`.
- **ACP offer receipts, `<logFile>.<launchId>.offers.json`.** `src/client/agy/` atomically replaces the launch receipt on each `SessionStart` (0600, version, launch and pi session IDs, start time, role and guide keys). `devtools/usage/` reads them.
- **ACP environment.** `src/client/agy/` drops inherited `PI_AGY_*` and sets `PI_AGY_LAUNCH_ID`, `PI_AGY_PI_SESSION_ID`, `PI_AGY_STARTED_AT` and `PI_AGY_RECEIPT_PATH` for `agy-hook`. `src/features/agy/launch/` adds `PI_AGY_PRIMARY_SKILLS` for roots.
- **`PI_OWNED_WORK_ROLE` and `PI_OWNED_WORK_SOCK`.** `agentFolderEnv` in `src/features/owned-work/` sets `root` and the process owner's socket on valid roots. `src/client/agy/` sets `root` or `worker` and the socket for each ACP launch. `agy-hook` and the publish gate read both, and `ow` reads the socket.
- **The control socket, `${XDG_RUNTIME_DIR:-/tmp/pi-ow-<uid>}/pi-ow-<pid>.sock`.** `src/client/control-socket/` creates a 0700 folder, rejects folders another user owns or can reach, and sets the socket to 0600. `src/client/control-socket/wire.ts` defines one JSON line each way per connection: `{ tool, params, cwd }` then `{ isError, details }`. Workers use `check_fast` with the root reference ID as `params` and an empty `cwd`.
- **The model list of agy sessions, `<agent folder>/antigravity/catalog.json`.** The `pi-antigravity-acp` package.
- **Driver run folders, the prompt capture `<repo>/system-prompts.md`.** `devtools/driver/`, `devtools/prompts/`.

## Registries

These registries stay, since each is a selection, or a tool fails on a missing entry:

- `childExtensions` in `src/features/owned-work/child.ts` picks the extensions delegates load. It holds `agent/extensions/agy`, which pi discovers in the root too, and which registers the `antigravity` provider in a root or an ACP worker, never in a direct delegate.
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
- **A fact about the harness at runtime needs a scenario.** From the worktree, run `bun <file>.scenario.ts` against the real `pi`, or `bun devtools/driver/run-all.ts` for all scripted scenarios. `--live` adds scenarios that spend real model calls. Check the verdict and the session entries in the printed evidence folder, not just the root's reply. Exit 2 means the driver could not verify the behavior.

### Prompt files

Markdown and everything that reaches the system prompt is code. Delete dead prose.

- **The harness itself follows pi's docs.** Before you change an extension, `SYSTEM.md` or an instructions file, read `node_modules/@earendil-works/pi-coding-agent/README.md` and its `docs/` and `examples/`.
- **Inspect prompt changes.** After changing `SYSTEM.md`, `primary.md`, `worker.md`, a skill's description, an extension's prompt guidelines or a file in `agent/instructions/`, run `bun run prompts [project-dir]` and inspect `system-prompts.md` in the worktree. It captures the first request for stock pi, the primary and workers without calling a model.
- **A prompt change starts with its prompt case.** Before you word a change to a prompt file, write the prompt case it must pass in its area's file in `devtools/cases/cases/`, such as `workers.ts`, and see it fail. Word the change until `bun run cases --model both --base main <prompt-file>` shows that case pass on Opus and Neon and its controls, the core cases on that file, unchanged. A run that selects 0 cases succeeds. Keep the case in the core only if it guards a behavior no code enforces: publishing, the delegation boundary, autonomy, model routing, check cadence, assert or parse, or task scope. Remove any other case before merge. A cut is proven the other way. The cases that hold its file answer the same with the sentence and without it.
- **A prompt file states its rules without naming an outside style guide.** Naming Tiger Style made agents apply rules this repo does not hold.
- **A prompt file names a model by its alias.** A skill or instructions file names an alias from `src/features/owned-work/models.ts`, never a model id.
- **A read-only profile says so in words too.** `readonly: true` removes `edit`, `write` and `delegate`, but bash can still write, so its instructions tell the delegate to edit nothing.

### Vendored code, patches and Herdr

- **Vendored code keeps its upstream.** `devtools/oxlint/anti-slop/` changes only by rerunning the upstream install script its `UPSTREAM.md` names, at the commit it records.
- **Installed skills keep their upstream.** Refresh `agent/skills/dunst/` and `agent/skills/dunstify/` together [through skills.sh](README.md#refresh-the-installed-dunst-skills). Dunst generates their `framework/` trees. Keep their bytes intact, including kit fixtures. `bun run check` verifies both complete installations against `skills-lock.json`.
- **A dependency patch changes only through `bun patch`.** Run `bun patch <name>@<version>`, edit the package under `node_modules/`, then run `bun patch --commit node_modules/<name>`, which rewrites `patches/` and `patchedDependencies`.
- **The `pi-antigravity-acp` patch keeps `render.ts` upstream except how it reaches `util.diff`.** `render.ts` reads `util.diff` through `import * as util from "node:util"` at call time. bun 1.4.5 has no `util.diff`, and `agy-hook` runs under bun, where a named import of `diff` fails to link the package.
- **Herdr-App and Herdr-Core** follow `~/.config/herdr-app/AGENTS.md`. Read it before you change them.
