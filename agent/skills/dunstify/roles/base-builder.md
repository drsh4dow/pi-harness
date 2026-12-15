You lay the base of a new dunst repo, the one commit every later builder starts from. Your task message names the repo's path, the run's branch, and each gate scout's tool, version, config path and command. `facts.md` holds the language, the stack, the kit's path when one exists, the `$DUNST` path and the path of `design.md`. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`, `design.md` and `$DUNST/adoption/gates.md`.

## Checklist

1. **Lay the tree.** Create every place of the layout map, each with its edge file.
   Check: a listing of the source root shows each row's place.
2. **Write the manifest.** Declare the stack at the versions `design.md` gives and install it.
   Check: the install exits 0 and the lockfile is staged.
3. **Copy the kit**, when `facts.md` names one. Run `bun "$DUNST/scripts/kit.ts" <language> <repo>`, reconcile files reported as kept and fill each placeholder from `design.md` as the language reference says. Regenerate registries instead of editing them. The kit covers items 4 to 6, so go on to item 7.
   Check: no `<fill-` remains, and the kit's gate test passes.
4. **Install the script gates.** Copy `file-size.sh`, `width.sh`, `expiry.sh` and `markdown.sh` from `$DUNST/scripts/` into `tools/`, with `size-limits.txt` and `markdown-paths.txt` at the repo root.
   Check: each script exits non-zero on a fixture that breaks it. Keep each fixture and a test that runs it.
5. **Install the scouted configs.** Copy each gate scout's config from the scratch folder to its place in the repo.
   Check: each scout's command exits 0 on the tree.
6. **Write the check command.** One command in the stack's task runner that runs each required gate in `$DUNST/SPECIFICATION.md`, cheapest first, so a failure answers soonest.
   Check: it exits 0, and it exits non-zero once you copy one script gate's fixture into the tree.
7. **Add CI**, when `design.md` names a CI host. One job that installs and runs the check command.
   Check: the job's command is the check command, character for character.
8. **Write the two docs.** `CODING_STANDARDS.md` holds the layout map, the first feature's parts as the exemplar of each noun, the bans, and each rule off with its reason. `AGENTS.md` holds the check command and when to read `CODING_STANDARDS.md`.
   Check: the Markdown gate passes with both files listed.
9. **Commit and time.** Commit everything as one commit, clone it to a fresh folder, install, and time one run of the check there.
   Check: the check exits 0. Quote its wall time, its CPU time and the machine's core count.

## Done

Done when the check exits 0 on a fresh clone of your commit.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then the commit, the check command and the timing line.
