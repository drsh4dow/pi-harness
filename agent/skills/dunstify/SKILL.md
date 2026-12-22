---
name: dunstify
description: Create, migrate or maintain a Dunst repository on explicit request.
disable-model-invocation: true
---

# Dunstify

Use only on explicit request. Preserve observable behavior unless the user approves a change.

Choose one workflow. Ask if the goal is unclear.

- [Create](create.md) a new or empty repo.
- [Migrate](migrate.md) existing code to Dunst for the first time.
- [Maintain](maintain.md) a previously aligned repo: repair local drift or reconcile a reviewed Dunst update.

Create and Migrate finish with working exemplars, passing checks and no baseline.

## Set up

1. Stop unless the host supports isolated Git worktrees and independent workers.
2. Resolve this file's real directory. Set `$DUNST` to its read-only `framework/`. Exclude the installed skill from application scans and moves. Stop on missing files; never fetch replacements.
3. In a private state folder outside all worktrees, record in `facts.md`: absolute `$DUNST` path, `$DUNST/VERSION` contents, language reference and kit path if available. On resume, resolve paths again and stop if the version changed.

Use bundled scripts and templates, `$DUNST/SPECIFICATION.md` for requirements, `$DUNST/GLOSSARY.md` for terms and `$DUNST/adoption/gates.md` for checks. Read the adoption guide for the language (`typescript.md`, `python.md`, `rust.md` or `other.md`), plus `effect.md` for Effect, `alchemy.md` for new Effect applications and `ui.md` for web apps.

## Run the chosen workflow

- Give readers and builders their role file, step inputs and absolute `facts.md` path. Have them read it first and resolve `$DUNST` from it. Send cold probes only their prescribed prompt.
- Before the first dispatch and at each new wave, read [Survey and progress](survey.md#set-capacity-before-dispatch). No project builds, tests or checks by readers. Verify each checklist item's evidence before accepting work.
- Present all design decisions and recommendations together. Wait for approval before starting builders. After approval, leave uncertain rules on and record unresolved choices under `## Waiting on you`. Allow file-specific rule exceptions only to preserve stored, sent or printed values.
- Give each builder its own branch, worktree and temporary directory. Prepare the primary first. Use offline preparation in each worker. Builders use `dev` while editing, then commit and run the builder check.
- Only the primary runs the full check, serially on the integrated tip, except as Create's builder check. Send failures with output to a fresh builder for the responsible module.
- Only the primary may publish, with user authorization. Otherwise report local branches and drafts.
