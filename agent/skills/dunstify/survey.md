# Survey and progress

Set `repo` to the absolute run worktree path and `state` to its private state folder outside Git. The primary alone updates `facts.md`, `modules.tsv` and `places.tsv`. Give workers separate report paths and temporary directories.

## Set capacity before dispatch

```sh
survey="$DUNST/scripts/survey/index.ts"
bun "$survey" capacity 2
```

The argument is the maximum simultaneous CPU threads **per heavy job**, including child tools. Use the larger of the configured limit and observed demand. Limit nested runners too. For example, with one task at a time set `RAYON_NUM_THREADS=2`, `GOMAXPROCS=2` and `CARGO_BUILD_JOBS=2` for a two-thread job. If tools overlap, add their limits. Run an unbounded tool alone only after fitting it to the available budget.

Keep one primary-owned `queue.tsv` through handback. Use the tab-separated header `id`, `class`, `state`. Record one row per role and module, e.g. `tally-reader`, `readers`, `pending`. Use `readers` or `heavy` and the work states below. Enqueue only jobs with verified prerequisites. Run `bun "$survey" wave "$state/queue.tsv" 2` before dispatch. Mark only the returned `start` IDs active, replace the file atomically, then launch those jobs. A zero-capacity wave starts nothing. Reconcile worker results before refilling slots. Choose one wave at a time:

- Up to `readers` lightweight workers. No builds, gate tools or tests.
- Up to `heavy` gate scouts, builders or probes. Count each worker for its whole lifetime. Run primary measurement and integrated checks alone.

Do not add the limits together. Wait for a slot before dispatch. Drain the wave before switching classes. Include unfinished classifiers and scorers. Recompute before each wave. The estimate reserves a quarter of CPUs and at least a quarter of available memory. It budgets 512 MiB per reader and 2 GiB per heavy job. Lower the limit for higher actual memory use. At zero slots, reduce nested parallelism or defer that class. Never offload without explicit approval of the machine.

## Resume first

If `before.json` exists, run:

```sh
bun "$survey" resume "$repo" "$state"
```

Require exit zero. On drift, compare the last recorded tip, worktree, framework and survey before changing any records. Recover unfinished folds or reconcile workers with their branches. Revalidate affected evidence before advancing the checkpoint. Use a new state folder for a different migration or framework. Never overwrite the old survey to clear an error.

Continue at `phase` with the saved inventory and reports. Skip verified rows. Check completed folds before dispatching new work. Resolve blockers and requeue pending work. Repeat any failed or outstanding integrated check before advancing. A checkpoint never substitutes for verification.

## Measure once on a new run

Start at a clean commit. Prepare the primary first where the repository provides `sh scripts/prepare.sh` or the installed `sh tools/prepare.sh`. Prepare new worktrees locally with the same command and `--offline`. Never share mutable dependency trees.

Set `build` and `test` to the native commands. Include every source and test folder with repeated `--root`. Add `--ceiling <kit>` for the TypeScript kit. Enable runner timings if available.

```sh
bun "$DUNST/scripts/measure.ts" "$repo" --root src --root tests \
  --run "$build" --run "$test" >"$state/before.tmp" &&
  mv "$state/before.tmp" "$state/before.json"
```

Stop on failure. Inspect stderr and any `runs` in the temporary report. Do not promote a failed report. Omit both commands only for verified green CI on the same commit. No other builds or tests this step.

Use `modules`, `importEdges`, `importCycles`, `filesOver5000Tokens`, `foldersOver20`, `ruleCounts` and `unstableRules` directly. Missing analysis is unknown, never zero. `inventory` groups supplied roots by observed files, probes tool versions, lists manifest commands and Make or Just recipes, and groups identical nonempty production files. `workspace.packages[].memberOf` matches declared manifest globs. Check unmatched packages, external workspace files, unsupported imports and generated commands against native tooling. Registration alone cannot prove execution. Give readers paths and unresolved questions instead of the full JSON.

## Record progress

Add these lines to `facts.md` after measurement. Replace both commit placeholders with `revision.commit` and the hash with `framework` from `before.json`. For the CI exception also record `Migration ci: <survey commit>` and the CI evidence.

```text
Migration phase: Survey
Migration commit: <current clean tip>
Migration survey: <original commit>
Migration framework: <VERSION hash>
Migration pins: unknown
Migration check: unknown
Migration baseline: unknown
Migration active: 0
Migration slots: 0
Migration modules: 0
Migration places: 0
```

Use phases `Survey`, `Design`, `Baseline`, `Cut`, `Exemplars`, `Move`, `Close`, `Probe`, `Done`. Keep the original commit and framework fixed. Advance the current commit after each accepted fold. Set pins to `passing` or `failing`, check to `passed` or `failed`, and baseline to the remaining violation count. Reset stale results to `unknown` when the tip changes. Record active builders and the heavy slot limit.

Before cutting or moving, list every planned item in the corresponding TSV and record its total in `facts.md`. Start each header with `id`, `state`, `branch`, separated by tabs. Append the columns required by the step. Use a unique module or place path and `-` for an unassigned branch. States are exclusive: `pending`, `active`, `blocked`, `completed` for folded work awaiting verification, `verified` after the step's checks. Replace each file by rename from a sibling temporary file.

After each wave, fold or blocker, run:

```sh
bun "$survey" status "$repo" "$state"
```

Report the phase, module and place counts by state, pins, baseline, builders against slots and last integrated check. Use `remaining` to locate unfinished rows. Run `dev` while editing, `gates` before handoff, `check` on the integrated tip and `check:cold` for independent verification. Use `bun run` for TypeScript and the corresponding Make or Just targets for Python or Rust.
