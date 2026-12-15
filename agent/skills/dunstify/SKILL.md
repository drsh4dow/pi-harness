---
name: dunstify
description: Create a Dunst repository or migrate an existing one on explicit request.
disable-model-invocation: true
---

# Dunstify

Preserve observable behavior unless the user approves a change. Finish with working exemplars, passing checks and no remaining baseline.

## Set up

Resolve this file's real directory. Its read-only `framework/` is `$DUNST`. Exclude the installed skill from application scans and moves. Stop if files are missing, or if the host cannot isolate Git worktrees and run independent workers. Never fetch a replacement.

Create a private state folder outside the worktrees. In `facts.md`, record the absolute `$DUNST` path, `$DUNST/VERSION` contents, language reference and kit path if present. On resume, resolve paths again and stop if the version changed.

Use `$DUNST/SPECIFICATION.md` for requirements, `$DUNST/GLOSSARY.md` for terms and `$DUNST/adoption/gates.md` for checks. Read the matching adoption guide: `typescript.md`, `python.md`, `rust.md` or `other.md`. Add `effect.md` or `ui.md` when applicable. Use the bundled scripts and templates.

## Run one workflow

[Create](create.md) for a new or empty repo. [Migrate](migrate.md) for existing code.

- Give each reader and builder its role file, step inputs and the absolute path to `facts.md`. Have them read it first and resolve `$DUNST` from it. Send cold probes only their prescribed prompt.
- Start independent readers together. Readers never run project builds, tests or checks. Verify the evidence for each checklist item before accepting work.
- Present all design choices and recommendations together. Wait for approval before starting builders. After approval, keep rules on if uncertain and record unresolved choices under `## Waiting on you`. Allow a file-specific rule exception only to preserve a stored, sent or printed value.
- Send each builder its branch and worktree. Isolate concurrent builders and fill available slots. Builders commit and run the builder check. Only the primary runs the full check, serially on the integrated tip, except when Create uses it as the builder check. Send failures and output to a fresh builder for the responsible module.
- Only the primary may publish, with user authorization. Otherwise report local branches and drafts.
