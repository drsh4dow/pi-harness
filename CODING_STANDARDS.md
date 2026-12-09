# Coding standards

The pi harness, built on pi and Herdr-Core. This repo is also pi's live config folder, `~/.pi`, so `.gitignore` is an allowlist for `agent/`.

## Layout map

One runtime, the bun process that pi and the bin commands run in, so `src/` is the runtime directory and no `src/shared/` contract exists. pi loads entry files by path, so they stay outside `src/`. `bun run boundaries` holds what each noun may import.

- **Entry file, extension.** `agent/extensions/<name>/index.ts` wires one feature into pi, which discovers the folder, with one call such as `feature(pi)` or `feature(process.env)(pi)`. Imports `#src/features/<name>/index.ts`.
- **Entry file, command.** The shim `agent/bin/<name>` and its entry `agent/bin/cmd/<name>.ts` wire one feature into argv. Imports feature and client edge files.
- **Feature.** `src/features/<name>/`, 19 folders with the groups `src/features/agy/` and `src/features/publish/`, holds one piece of harness behavior behind `index.ts`. Imports its own files, edge files of features, `src/client/` and `src/primitives/`.
- **Client.** `src/client/<name>/`, 13 folders, is the adapter to one outside system and the one writer of a durable value. Imports its own files, edge files of other clients and `src/primitives/`.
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
- **Agy.** `src/client/agy/` holds what a harness session of the Antigravity CLI is made of: its env variables, agents and tools, harness settings, launch flags, hook wire types and plugin install.

## Durable values

Each durable value has one writer.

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
- **The model list of agy sessions, `antigravity/catalog.json` in the user agent folder.** The `pi-antigravity-acp` package.
- **Driver run folders, `system-prompts.md`.** `devtools/driver/`, `devtools/prompts/`.
- **The agy hook bundle `agent/build/cmd/agy-hook.js` with its bytecode `agy-hook.js.jsc`, the held-event store `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/<conversationId>/held/`, and the skill mask `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/skill-mask/`.** `src/client/agy/`.

## Registries

These registries stay, since each is a selection, or a tool fails on a missing entry:

- `childExtensions` in `src/features/owned-work/child.ts` picks the extensions delegates load.
- `knip.jsonc` entries and the default-export exemption in `oxlint.config.ts` list the files pi loads by path.
- A new top-level source folder needs a place in the `lint`, `boundaries`, `sg` and `width` scripts of `package.json`, in `include` of `tsconfig.json`, in `project` of `knip.jsonc`, in `devtools/test.sh` and `devtools/affected/graph.ts`, and in each gate's list under `checkInputs` in `package.json`. `devtools/gates/roots.test.ts` fails on a list that leaves it out.

## Bans

Each API below belongs to its owner. Elsewhere, call the function its message names, and add it to the owner when the owner has none. `devtools/gates/bans.ts` holds the oxlint bans, and `devtools/ast-grep/rules/` the rest. Runtime code is `src/` and `agent/` outside tests.

- **File system, child processes and HTTP clients** in runtime code belong to `src/client/**`. Call the client that owns the file or system, such as `Store` from `#src/client/web-cache/index.ts`, `stdoutOf` or `passthrough` from `#src/client/child-process/index.ts`, or `Web` from `#src/client/web/index.ts`.
- **`fetch`** in runtime code and tests belongs to `src/client/web/**` and `src/client/providers/**`. Call `Web` or the provider's client.
- **`Bun.serve`** outside tests belongs to `devtools/driver/scripted/**`. Call `scripted` from `#devtools/driver/index.ts`.
- **Raw timers**, everywhere, have no owner. Wait with `Effect.sleep` or a `Schedule`.
- **Fixed sleeps** in tests have no owner. Call `eventually` from `#src/primitives/eventually.ts`.
- **The environment** in runtime code, with ast-grep's `no-import-meta-env` and `no-globalthis-chain`, belongs to `agent/extensions/*/index.ts` and `agent/bin/cmd/*.ts`. Take it as the entry file's argument, or read one variable with Effect's `Config`.
- **Effect runners** in runtime code belong to `src/client/pi/host/**`. Hand the Effect to `run` or `fork` from `piHost` in `#src/client/pi/index.ts`.
- **pi's `parseFrontmatter`** belongs to `src/primitives/frontmatter.test.ts`. Call `parseFrontmatter` from `#src/primitives/frontmatter.ts`.
- **pi's `getAgentDir`, `SettingsManager` and `loadSkills`** belong to `src/client/pi/**`. Call `#src/client/pi/index.ts`.
- **`pi-antigravity-acp`** belongs to `src/client/agy/**`. Call `#src/client/agy/index.ts`.
- **Raw git**, ast-grep's `no-raw-git`, belongs to `src/client/git/**`. Call `git` from `#src/client/git/index.ts`.
- **Model registry lookups** in owned-work, ast-grep's `delegate-model-lookup`, belong to `src/features/owned-work/models.ts`. Call its `modelOf`.
- **Dynamic `import()` and a relative import without `.ts`** have no owner. Import at the top of the file and end the path in `.ts`.
- **Comments**, ast-grep's `no-comments`, have no owner. Say it with a name, a type, an assertion, a test, an issue or the commit body.

## Gates

Cross folders with the `#src/*` and `#devtools/*` subpath imports. `bun run gates` runs these scripts of `package.json` in parallel, cheapest first, and `bun run check` adds `test`. `agent/bin/check` keeps one receipt per gate, keyed on its `checkInputs`.

| Gate         | Runs                                          | Its failure points to                            |
| ------------ | --------------------------------------------- | ------------------------------------------------ |
| `expiry`     | `devtools/expiry.sh`                          | the exception to end or renew with the user      |
| `fmt:check`  | `oxfmt --check`                               | `bun run fmt`                                    |
| `markdown`   | `devtools/markdown.sh`, through the budget    | the stray file, or `markdown-paths.txt`          |
| `registry`   | `bun devtools/gates/registry.ts --check`      | `bun devtools/gates/registry.ts`                 |
| `sg`         | `ast-grep scan`, through the budget           | the function the rule's message names            |
| `file-size`  | `devtools/file-size.sh`                       | the folder rule, or the `baseline` line to lower |
| `width`      | `devtools/width.sh`                           | the folder rule, or the `baseline` line to lower |
| `knip`       | `knip`, through the budget                    | the unused export, type, file or dependency      |
| `lint`       | `oxlint` with type checks, through the budget | the rule's help, or the function a ban names     |
| `boundaries` | `depcruise`, through the budget               | the placement order, the edge file or the cycle  |
| `test`       | `devtools/test.sh`, in `check` only           | the failing test                                 |

A new gate gets a fixture test beside those of its kind in `devtools/gates/`, which share the helpers in `scratch.fixture.ts`.

## Baseline

The violations left during the dunstify run are counts that may only fall: `oxlint-suppressions.json`, `.dependency-cruiser-known-violations.json`, `budget.txt` for knip, ast-grep, markdown and type errors, and the `baseline` lines of `size-limits.txt`. The `lint`, `boundaries`, `sg`, `knip` and `markdown` scripts run their tool through the budget, `bun devtools/gates/budget/index.ts`, which fails on a count above its baseline or below it.

- **Record.** `bun devtools/gates/budget/index.ts record` writes the lower counts. While a count is above its baseline it exits 1 and writes nothing. Commit what it writes.
- **Finish.** `bun devtools/gates/budget/index.ts finish` exits 1 while a count is left. At zero it deletes the baseline files, `pins/` and `devtools/gates/budget/`, and puts the raw tool calls back in `package.json`. Then drop `@ast-grep/cli` and `dependency-cruiser` from `ignoreDependencies` in `knip.jsonc`, and this section.

## Rules off

`oxlint.config.ts` turns these rules off or narrows them. A rule goes off only with the user's approval, or when files prove that no spelling satisfies it and another rule together.

- **Effect and pi idioms, design.md Item 4.** `sort-keys`: sorting changes stored bytes. `prefer-readonly-parameter-types`: pi and Effect types are not deeply readonly. `explicit-function-return-type`, `explicit-module-boundary-types`: inferred. `no-magic-numbers`: `Schedule.recurs(3)`. `no-array-callback-reference`, `no-array-method-this-argument`, `no-array-for-each`, `prefer-await-to-callbacks`: they misread data-first `Arr` and `Effect` calls. `func-names`: `Effect.gen(function* () {})` is anonymous. `group-exports`, `exports-last`: each value is exported inline. `no-rest-spread-properties`: updates and Effect options spread objects. `no-ternary`: plain ternaries. `consistent-type-specifier-style`: a mixed import keeps its inline `type`. `api-stability-leak`: the services `allowedUnstableApis` lists. `no-undefined`: pi and `exactOptionalPropertyTypes` take `undefined`. `missing-concurrency-option`: it restates the default. `max-dependencies`: each Effect namespace is an import. `no-optional-chaining`: pi's optional fields. `throw-new-error`: it misreads `Schema.TaggedError`. `no-underscore-dangle`: `_tag`. `max-classes-per-file`: tagged errors and services are classes.
- **Narrowed, design.md Item 4.** `one-var` to `"never"`, so a guard between two values keeps its order. `new-cap` with `capIsNew: false` for Effect constructors. `no-use-before-define` for functions and variables, so mutual recursion passes.
- **Collisions.** `no-named-export` and `prefer-default-export` collide with `no-default-export`, `no-top-level-await` with `prefer-top-level-await`, `promise-function-async` with `async-function` and `no-async-await`, and `no-namespace` with `prefer-namespace-import`. `no-duplicate-imports` allows separate type imports, and `sort-imports` leaves declaration order to oxfmt.
- **Standing choices.** `max-lines`, `max-lines-per-function` and `max-statements`: the file cap, `complexity` and `max-depth` bound them.
- **Exemptions until 2027-03-08.** `approvedExemptions` holds each one-file exception, with its files and reason as data: default exports pi loads by path, `process.env` in the prompt capture and the scenarios, `node:dns` and `node:net` in the URL guard, five parameters in pi's handlers, and the merge-gate scenario's 20 s `Effect.sleep`.

## Rules that need judgment

### Code

- **A gate that fails caught something.** Fix the code. When a rule is wrong for this repo, such as an Effect or pi idiom it rejects, take it to the user with what it flags and your pick. An approved off goes in the ledger with its reason, and the idiom joins `devtools/oxlint/fixtures/effect-pi-idioms.ts`. An exception, an `approvedExemptions` entry or a line in `size-limits.txt`, carries its reason and an `until` date at most 90 days out.
- `React Hook "use"` on an Effect service means you get the service with `yield* <Service>` inside `Effect.gen`.
- **Each durable value has one writer.** A new file, store or label gets its folder in `src/client/` before a feature writes it, every writer calls that client, and a ban in `devtools/gates/bans.ts` names it.
- **New product work adds a folder.** A new piece of behavior goes in `src/features/<name>/`, with its entry file in `agent/extensions/<name>/index.ts` or `agent/bin/cmd/<name>.ts`.

### Tests

- **Tests run in parallel workers.** A test shares no fixed path, port or process with another file.
- **A fact about the harness at runtime needs a scenario.** Prove it with a `*.scenario.ts` run by the driver, as `.pi/skills/verify-pi-harness/references/driver.md` describes, not with a unit test or a reading of the code. For what a whole root run does under a prompt, follow `.pi/skills/verify-pi-harness/SKILL.md`.

### Prompt files

Markdown and everything that reaches the system prompt is code. Delete dead prose.

- **The harness itself follows pi's docs.** Before you change an extension, `SYSTEM.md`, a role file or a principle, read `node_modules/@earendil-works/pi-coding-agent/README.md` and its `docs/` and `examples/`.
- **Prompt changes get a look at the result.** After changing `SYSTEM.md`, a role file, a principle, an extension's prompt guidelines or a file in `agent/instructions/`, capture the prompts as `.pi/skills/verify-pi-harness/features/prompts.md` describes.
- **A prompt change starts with its prompt case.** Before you word a change to a prompt file, write the prompt case it must pass in its area's file in `devtools/cases/cases/`, such as `roles.ts`, and see it fail. A new area's file exports a const named for the file, and `bun devtools/gates/registry.ts` adds it to that folder's `index.ts`. Word the change until `bun run cases --base main <prompt-file>` shows that case pass and its controls, the core cases on that file, unchanged. A run that selects 0 cases succeeds. Keep the case in the core only if it guards a behavior no code enforces: publishing, the delegation boundary, autonomy, model routing, check cadence, assert or parse, or task scope. Remove any other case before merge. A cut is proven the other way. The cases that hold its file answer the same with the sentence and without it.
- **A prompt file states its rules without naming an outside style guide.** Naming Tiger Style made agents apply rules this repo does not hold.
- **A prompt file names a model by its alias.** A skill, playbook, role or instructions file names an alias from `src/features/owned-work/models.ts`, never a model id.
- **A read-only profile says so in words too.** `readonly: true` drops only the `edit` and `write` tools and bash still writes, so its instructions tell the delegate to edit nothing.

### Vendored code, patches and Herdr

- **Vendored code keeps its upstream.** `devtools/oxlint/anti-slop/` changes only by rerunning the upstream install script its `UPSTREAM.md` names, at the commit it records. The code inside skills and playbooks (`scripts/`, `templates/`, `cli/`) is outside oxfmt and oxlint, and `bun run test:skills` and `bun run test:templates` run its tests, which CI runs only when a skill changes.
- **A dependency patch changes only through `bun patch`.** Run `bun patch <name>@<version>`, edit the package under `node_modules/`, then run `bun patch --commit node_modules/<name>`, which rewrites `patches/` and `patchedDependencies`. The type check reads a package that ships `.ts` sources under this repo's flags, so a patch leaves no unused import, local or parameter.
- **Herdr-App and Herdr-Core** follow `~/.config/herdr-app/AGENTS.md`. Read it before you change them.
