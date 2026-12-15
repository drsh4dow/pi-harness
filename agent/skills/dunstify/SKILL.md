---
name: dunstify
description: Create a new Dunst repo or migrate an existing one. Only when the user explicitly invokes Dunstify.
disable-model-invocation: true
---

# Dunstify

Run only on explicit user request. Convert the whole repo in one run. Preserve observable behavior unless the user approves a change. Finish with working exemplars, checks and no remaining baseline, not a cleanup plan.

## Resolve Dunst first

Resolve this `SKILL.md` to its real path, following symlinks. Resolve workflows and roles from its containing directory. The `framework/` directory beside this file is `$DUNST`. Read its `VERSION` and use this absolute directory throughout the run. No separate checkout, environment variable or companion skill is needed.

Treat this installed skill as read-only. If installed in the project, exclude it from surveys, moves and gate scans of application code. If the bundle is incomplete, stop and report the missing path. Never fetch another copy during a task.

Read `$DUNST/SPECIFICATION.md` for the rules and placement order and `$DUNST/GLOSSARY.md` for the terms. Use `$DUNST/adoption/gates.md` and the language reference (`$DUNST/adoption/<language>.md` for TypeScript, Python or Rust, in lowercase; otherwise `$DUNST/adoption/other.md`). For Effect or web UI work, add `$DUNST/adoption/effect.md` or `$DUNST/adoption/ui.md` respectively. Use only `$DUNST/scripts/` and `$DUNST/templates/` for Dunst tools and kits.

## How a run works

The primary reads one workflow, then coordinates, judges and folds the workers' results. Use Git worktrees and independent workers, including fresh agents for cold probes. If the host cannot provide them, stop and report what's missing. Keep a private state folder for the run outside both trees.

- **`facts.md`.** Record the absolute `$DUNST` path, the value in `$DUNST/VERSION`, the language reference and any kit path, alongside the workflow's facts. On resume, resolve again and refresh paths for the same version. Stop on a version change. Tell every reader and builder to read `facts.md` first and take `$DUNST` from it, not the environment. Cold probes get only what their own Send table names.
- **Assignments.** Give each reader or builder a distinct name. Start it in its working directory with the instructions from the `roles/` file its step names. Send the assignment, the absolute path to `facts.md` and the values from the step's Send table.
- **Readers and builders.** A **reader** reads and reports. It runs no build, no test and no check. Start in one turn every reader that waits on no other result. A **builder** edits and commits in its own worktree on its own branch, and verifies with the **builder check**, the command `facts.md` names for it. Run builders up to the **builder slots**, the number in `facts.md`, and start the next one the moment a slot frees.
- **The full check.** Only you run it, one run at a time, on the tip of the run's branch once a step's branches have folded. The one exception is a new repo, where the check takes seconds and Create names it as the builder check. A failing test file names its module, and that module goes to a fresh builder with the output.
- **The stop.** A run stops once, with one message that holds every design decision and your pick for each. Readers whose work no answer changes keep running through it. Builders start after the user approves. After the stop, a question no proof settles gets the pick that keeps every rule on, recorded under `## Waiting on you`. A rule goes off for one file only to keep a value the program stores, sends or prints.
- **Publication.** Only the primary may publish, and only with the user's authorization. Without it, leave branches and drafts local and report them instead.

## Pick the workflow

- The repo holds no source yet, or the user asks for a new repo. Read [`create.md`](create.md).
- The repo holds code. Read [`migrate.md`](migrate.md).

Read only that one.
