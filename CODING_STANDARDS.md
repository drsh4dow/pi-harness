# Coding standards

The pi harness, built on pi and Herdr-Core. This repo is also pi's live config folder, `~/.pi`, so `.gitignore` is an allowlist for `agent/`.

## Layout

One runtime, the bun process that pi and the bin commands run in, so `src/` is the runtime directory. pi loads entry files by path, so they stay outside `src/`. `bun run boundaries` holds what each noun may import.

- **Entry file (extension).** `agent/extensions/<name>/index.ts` wires one feature into pi, which discovers the folder.
- **Entry file (command).** `agent/bin/<name>.ts` and its shim wire one feature into argv.
- **Feature.** `src/features/<name>/` holds one piece of harness behavior, and its edge file is `index.ts`.
- **Client.** `src/client/<name>/` is the adapter to one outside system, and the one writer of a durable value.
- **Client group.** `src/client/<group>/` (`pi`, `terminals`, `providers`, `github`) holds related clients as inner modules behind one `index.ts`.
- **Pi host.** `src/client/pi/host/` is the one place that runs an Effect.
- **Git.** `src/client/git/` runs git with the caller's repository variables, such as `GIT_DIR`, dropped.
- **Child process.** `src/client/child-process/` runs a command for its stdout, for the git, gh and agy clients and the agy plugin's `agy-prompt` call, or hands it the caller's terminal, for the `git` and `gh` wrappers in `agent/bin/` and the delegate that ow-spawn runs.
- **Agy.** `src/client/agy/` holds what a harness session of the Antigravity CLI is made of: its env variables, agents and tools, harness settings, launch flags, hook wire types and plugin install.
- **Primitives.** `src/primitives/` knows no feature and owns no state.
- **Inner module.** Any folder inside a feature, a client or `devtools/<name>/` holds a concept with its own `index.ts`.
- **Test code.** `*.test.ts`, `*.fixture.ts` and `*.scenario.ts` files sit beside their subject.
- **Dev tools.** `devtools/<name>/` holds the scenario driver, the gates and reports.

`herdr/`, and the `scripts/`, `templates/` and `cli/` folders shipped inside skills and playbooks, are outside the map.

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
- **The agy hook bundle `agent/build/agy-hook.js` with its bytecode `agy-hook.js.jsc`, the held-event store `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/<conversationId>/held/`, and the skill mask `${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/skill-mask/`.** `src/client/agy/`.

These registries stay, since each is a selection, or a tool fails on a missing entry:

- `childExtensions` in `src/features/owned-work/child.ts` picks the extensions delegates load.
- `knip.jsonc` entries and the default-export override in `oxlint.config.ts` list the files pi loads by path.
- A new top-level source folder needs a place in the `lint`, `boundaries` and `width` scripts of `package.json`, in `include` of `tsconfig.json`, in `project` of `knip.jsonc` and in each gate's list under `checkInputs` in `package.json`, so a gate's receipt sees edits there. Nothing catches a folder left out.

## Growth

**The folder rule.** A file over its cap becomes a folder named for its concept. What its callers use moves to the folder's `index.ts`, and its parts become modules inside. It never becomes a suffixed sibling such as `report-utils.ts`. A folder over its cap groups its files into such folders, one per concept. The tests of an `index.ts` count like any other file, and when they crowd the folder they go into folders named for the behavior they exercise.

**The placement order.** Place each part of a file or folder over its cap by the first question that fits:

1. Does it know no feature and no outside system, and own no state? It goes to `src/primitives/`.
2. Does it write a durable value or know an outside system? It goes to `src/client/`.
3. Is it a concept with its own interface? It becomes an inner module, with its tests inside.
4. Is the file one concept that the user granted an exception? It stays whole.

What is left is what the callers use, and it stays in `index.ts`.

## Rules that need judgment

- **A gate that fails caught something.** Fix the code. When a rule is wrong for this repo, such as an Effect or pi idiom it rejects, take it to the user with what it flags and your pick. A rule goes off only with their approval, or when files prove that no spelling satisfies it and another rule together. Its off line in `oxlint.config.ts` names the reason, and the idiom joins `devtools/oxlint/fixtures/effect-pi-idioms.ts`. An exception for one file is an override in `oxlint.config.ts` with its reason beside it. A folder allowed past 20 entries is a `path max` line in `size-limits.txt`, which `devtools/width.sh` parses with no room for a reason, so the commit that adds the line gives the reason.
- **A new gate gets a fixture.** Add a test to `devtools/gates/gates.test.ts` that shows the gate rejects a fixture breaking it.
- `React Hook "use"` on an Effect service means you get the service with `yield* <Service>` inside `Effect.gen`.
- **Each durable value has one writer.** A new file, store or label gets its folder in `src/client/` before a feature writes it, and every writer calls that client.
- **New product work adds a folder.** A new piece of behavior goes in `src/features/<name>/`, with its entry file in `agent/extensions/<name>/index.ts` or `agent/bin/<name>.ts`.
- **Tests run in parallel workers.** A test shares no fixed path, port or process with another file.
- **A fact about the harness at runtime needs a scenario.** Prove it with a `*.scenario.ts` run by the driver, as `devtools/driver/README.md` describes, not with a unit test or a reading of the code. For what a whole root run does under a prompt, follow `.pi/skills/verify-pi-harness/SKILL.md`.
- **The harness itself follows pi's docs.** Before you change an extension, `SYSTEM.md`, a role file or a principle, read `node_modules/@earendil-works/pi-coding-agent/README.md` and its `docs/` and `examples/`.
- **Prompt changes get a look at the result.** After changing `SYSTEM.md`, a role file, a principle, an extension's prompt guidelines or a file in `agent/instructions/`, capture the prompts as `.pi/skills/verify-pi-harness/features/prompts.md` describes.
- **A prompt change starts with its prompt case.** Before you word a change to a prompt file, write the prompt case it must pass in its area's file in `devtools/cases/cases/`, such as `roles.ts`, and see it fail. A new area's file joins the list in that folder's `index.ts`. Word the change until `bun run cases --base main <prompt-file>` shows that case pass and its controls, the core cases on that file, unchanged. A run that selects 0 cases succeeds. Keep the case in the core only if it guards a behavior no code enforces: publishing, the delegation boundary, autonomy, model routing, check cadence, assert or parse, or task scope. Remove any other case before merge. A cut is proven the other way. The cases that hold its file answer the same with the sentence and without it.
- **A prompt file states its rules without naming an outside style guide.** Naming Tiger Style made agents apply rules this repo does not hold.
- **A prompt file names a model by its alias.** A skill, playbook, role or instructions file names an alias from `src/features/owned-work/models.ts`, never a model id.
- **A read-only profile says so in words too.** `readonly: true` drops only the `edit` and `write` tools and bash still writes, so its instructions tell the delegate to edit nothing.
- **Vendored code keeps its upstream.** `devtools/oxlint/anti-slop/` changes only by rerunning the upstream install script its `UPSTREAM.md` names, at the commit it records. The code inside skills and playbooks (`scripts/`, `templates/`, `cli/`) is outside oxfmt and oxlint, and `bun run test:skills` and `bun run test:templates` run its tests, which CI runs only when a skill changes.
- **A dependency patch changes only through `bun patch`.** Run `bun patch <name>@<version>`, edit the package under `node_modules/`, then run `bun patch --commit node_modules/<name>`, which rewrites `patches/` and `patchedDependencies`. `tsc` checks a package that ships `.ts` sources under this repo's flags, so a patch leaves no unused import, local or parameter.
- **Herdr-App and Herdr-Core** follow `~/.config/herdr-app/AGENTS.md`. Read it before you change them.
