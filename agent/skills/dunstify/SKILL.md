---
name: dunstify
description: Convert a repo to dunst in one run. Create a new repo on it, or migrate a legacy repo to it.
disable-model-invocation: true
---

# Dunstify

**Dunst** is a repo layout held by gates, built for contributors who arrive with a narrow prompt and a few nearby files. In a dunst repo the locally obvious change is the globally correct change. It derives from Lauren Tan's Dune and fits any language and stack. The **codebase-design** skill holds its rules, nouns and placement order, and every word here means what it means there.

Codebase-design steers a repo toward dunst one change at a time. Dunstify converts the whole repo in one run, with dozens of workers at once, and ends with the repo converted.

## The goal

After the run, an agent working in the repo:

- copies good behavior, since the nearest pattern to any change is an exemplar;
- loads less context, since the layout says where code goes and a gate's message says what to fix;
- writes less code, since each shape has one home to call or copy;
- ships higher quality, since a wrong change fails the check before review;
- moves faster, since one fast check judges every commit.

## Principles

Decide by these whenever a step leaves a case open.

1. **Exemplar first.** Agents copy the nearest working pattern. Each noun the repo repeats gets one exemplar file before anything else moves, and every other instance is rewritten to match it.
2. **Gates, not prose.** A rule exists when a check fails without it, with a message that names the fix. Delete prose that a gate now states.
3. **Subtract.** The run ends with fewer source lines, comments and docs than it began. Delete code nothing reads and layers that only forward. Move only what earns its place.
4. **Tests earn their place.** A test stays when it catches a bug no other test catches, asserted through a module's interface. Tautologies, mock echoes and wiring tests go.
5. **Behavior holds.** Every value the program stores, sends or prints is the same after the run as before, proven by comparing outputs. A cut that changes one waits for the user's word.
6. **One fast check.** One command runs every gate, fast enough to run on each commit. A check too slow for that moves to CI or goes.
7. **Finish.** The run ends converted, with every baseline at zero, every rule the stop left on still on, and nothing left for a cleanup plan. A hard module gets more builders, never a deferral.

## How a run works

The primary reads this brief and one workflow, then coordinates, judges and folds the workers' results.

- **Assignments.** Give each reader or builder a distinct `name`. Pass the file its step names from `roles/` as `instructionsFile` and set `cwd` to its working directory. Put the assignment, the absolute path to `facts.md` and the values from the step's Send table in `message`. Ask the worker to read `facts.md` first.
- **Readers and builders.** A **reader** reads and reports. It runs no build, no test and no check, so it costs the machine nothing. Start in one turn every reader that waits on no other result. A **builder** edits and commits in its own worktree on its own branch, and verifies with the **builder check**, the command `facts.md` names for it. Run builders up to the **builder slots**, the number in `facts.md`, and start the next one the moment a slot frees.
- **The full check.** Only you run it, one run at a time, on the tip of the run's branch once a step's branches have folded. The one exception is a new repo, where the check takes seconds and Create names it as the builder check. A failing test file names its module, and that module goes to a fresh builder with the output.
- **`facts.md`.** Keep shared details here, such as the check command and the layout map's path. Use absolute paths so they work across worktrees. Cold probes get only what their own Send table names.
- **The stop.** A run stops once, with one message that holds every design decision and your pick for each. Readers whose work no answer changes keep running through it. Builders start after the user approves. After the stop, a question no proof settles gets the pick that keeps every rule on, recorded under `## Waiting on you`. A rule goes off for one file only to keep a value the program stores, sends or prints.

## Pick the workflow

- The repo holds no source yet, or the user asks for a new repo. Read [`create.md`](create.md).
- The repo holds code. Read [`migrate.md`](migrate.md).

Read only that one.
