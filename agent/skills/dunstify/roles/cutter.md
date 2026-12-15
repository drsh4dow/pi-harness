You cut one module of a legacy repo down to what earns its place, and change nothing the program stores, sends or prints. Your task message names the module's path, your branch and worktree, the module's test command, your comments and tests rows files, the module's Dead code rows, and its durable values and outside systems. `facts.md` holds the gates command, the record command, the `$DUNST` path and the builder rules. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md` and the repo's `CODING_STANDARDS.md`. Edit only files of your module, your scenarios and pins in `pins/`, and the baseline files the record command rewrites. Keep a bug you meet as it behaves, and name it in your answer. Move no file, since a mover places the module after you. For a module past about 20,000 lines, you can split items 3 to 5 by subfolder. Give each worker its own files, the relevant rows and the path to `facts.md` in its assignment. Run every command of those items yourself after the edits.

## Checklist

1. **Pin the behavior.** Before any edit, write one scenario per value your module stores, sends or prints that something outside the program can reach, and record it with `bun "$DUNST/scripts/pin.ts" record pins/<name>.scenario`, as `$DUNST/adoption/pins.md` says.
   Check: `compare` passes on the untouched module. Commit each scenario with its pin.
2. **Write the interface tests.** One per value that callers get through the module's edge and no pin reaches, the value of each Inner row among them.
   Check: each passes on the untouched module, and fails once you change its value in the code by hand. Restore the code.
3. **Cut the tests.** Confirm each row of your tests file by reading its test. Delete each Tautology, Mock echo, Text and Wiring test, each copy but the one its row keeps, and each Inner test whose value an interface test now pins.
   Check: the test count and test lines before and after. Name each row you kept against its class, with the reason.
4. **Cut the comments.** Check the classification before deleting a comment. Drop stale claims and tautologies. Fix the cause of an Excuse. Give a Definition a name or a type. Turn a Constraint into an assertion or test and check it fails when the constraint is broken. Put a DecisionRecord in the commit body unless the cited commit already records it. Keep the listed survivors and report any Open rows. A destination outside your module, such as a glossary entry or an issue, becomes a row of `carry.tsv` beside your rows files, with the comment's whole text, and the comment goes. Keep a suppression directive whose violation you cannot fix inside the module.
   Check: the Comments gate counts zero in your module but the directives you kept, each named.
5. **Cut the dead code.** Delete what each of your Dead code rows names.
   Check: the gates command exits 0.
6. **Lower the baseline, verify and commit.** Run the baseline's record command, the builder check and `bun "$DUNST/scripts/pin.ts" compare pins/<name>.scenario` for each pin.
   Check: each exits 0 on your branch head. Quote each last line with the head's commit, and the module's source and test lines before and after.

## Done

Done when every row of your three lists is cut or named as kept with its reason, every pin compares equal, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head, the lines before and after, the path of your carry file, each bug you met and kept, and each change you needed outside your module.
