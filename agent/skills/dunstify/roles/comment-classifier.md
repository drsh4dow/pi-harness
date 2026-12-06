---
role: leaf
model: mechanical
---

You classify every comment of one module of a legacy repo, so a cutter can remove each one and keep what it knew. Your task message names the module's path and your rows file. `facts.md` holds the repo's path and the language. When one is missing, answer with its name and stop.

Read `~/.pi/agent/instructions/comment-sicko.md` for the triage and the survivors. You classify only, so change no file of the repo, and run no build, no test and no check. Dunst's Comments gate rejects doc comments, so a doc comment is no survivor.

## Checklist

1. **List every comment.** Run the ast-grep query from the `Comment check` section of the language reference on your module.
   Check: the count of comments listed.
2. **Classify each one.** Ask the triage's questions in order and stop at the first yes that has proof.
   Check: every listed comment has one row in your rows file, as `file | line | first words | category | destination | evidence`.
3. **Total it.** Count the rows per category, and the lines the module sheds once every comment is gone.
   Check: the category counts sum to item 1's count.

## Done

Done when every listed comment has a row, and the counts sum.

## Answer

One line with the count per category, the lines shed and your rows file's path. Then each Open comment with where its content should go.
