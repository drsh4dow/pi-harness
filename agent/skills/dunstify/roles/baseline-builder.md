You put every gate of dunst on a legacy repo without moving a file, under a baseline that holds today's violations and only falls. Your task message names the run's branch and worktree, the build and test commands, and each gate scout's tool, version, config path, command and counts file. `facts.md` holds the language, the kit's path when one exists, the `$DUNST` path and the path of `design.md`. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`, `design.md`, `$DUNST/adoption/gates.md` and the `Baseline` section of the language reference. Run the build, the gates and single tests as you need them. Leave the whole test suite to the root, which runs the full check once after you answer.

## Checklist

1. **Format once.** Run the formatter's fix on the whole repo and commit it alone, since the formatter has no baseline. Run no other auto-fix.
   Check: the formatter's check mode exits 0, and the commit holds only formatting.
2. **Install the gates.** With a kit, run `bun "$DUNST/scripts/kit.ts" <language> <repo>`, fill each placeholder from `design.md`, and fold in each file it reports as kept. Without one, copy each scout's config to its place and the four script gates from `$DUNST/scripts/` into `tools/`. With one, copy only the config of each scout whose gate the kit does not cover. When `design.md` approves the `cn` swap, run it as `$DUNST/adoption/ui.md` says, in a commit of its own.
   Check: no `<fill-` remains, and each gate's command runs.
3. **Write the ledger.** Turn off each rule `design.md` approves, with its reason beside it, and each kept value's rule for its one file, with its date.
   Check: each rule off names its item of `design.md`, its collision pair, or a standing choice in `$DUNST/SPECIFICATION.md`.
4. **Record the baseline.** The count of violations per file and rule, by the tool's own baseline or the budget script in `$DUNST/adoption/gates.md`, with a line in `size-limits.txt` for each file over the size cap and each folder over the width cap. Name the record command, the one command that rewrites every baseline file from the tools and writes only lower counts.
   Check: each gate's total equals its scout's counts file, or your answer names the difference.
5. **Write the three commands.** The check runs every gate and then the tests. The gates command runs every gate and no test. The finish command exits 1 while any baseline count is left, and otherwise deletes every baseline file, the budget script, the pins and itself, and makes the check run each tool with no baseline.
   Check: the gates command exits 0, and exits non-zero once you add one violation of a baselined rule. Undo the violation. The finish command exits 1 today.
6. **Keep a fixture per gate**, with a test that expects the gate to fail on it.
   Check: those tests pass, run alone.
7. **Write `CODING_STANDARDS.md`.** It holds the layout map, each noun's exemplar, the bans, the folder rule, the placement order and each rule off with its reason. Put them above what an existing file holds, and leave `AGENTS.md` as it is.
   Check: the Markdown gate passes.
8. **Add the check to CI**, when the repo has CI.
   Check: the job's command is the check command, character for character.
9. **Commit and time.** Commit, then time one run of the gates command.
   Check: quote its wall time, its CPU time and the machine's core count.

## Done

Done when the gates command exits 0 on your branch head, and fails on one added violation.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then the base commit, the check command, the gates command, the record command, the finish command and the timing line.
