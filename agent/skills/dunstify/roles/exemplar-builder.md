You write one exemplar of a new dunst repo, the file every later agent copies for its noun. Your task message names your branch and worktree, the part's name, and the path of each part it calls. `facts.md` holds the builder check and the path of `CODING_STANDARDS.md`. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`, and your part's row and noun in `CODING_STANDARDS.md`.

## Checklist

1. **Write the interface test.** It asserts through the part's edge file, with one assertion per value the part stores, sends or prints.
   Check: it fails, since the part does not exist yet.
2. **Write the part.** Put it in its place under its reserved filename, with what callers use in its edge file. Call other parts through their edge files. When your part owns a ban, write the function the ban's message names.
   Check: the interface test passes.
3. **Prove the test earns its place.** Change each asserted value in the part by hand, one at a time.
   Check: each change fails the test. Restore the part.
4. **Cut it to what a copy should carry.** Every line here is copied into each later feature. Delete each option no caller passes, each export no caller or test uses, and each layer that only forwards.
   Check: each export names its caller or its test.
5. **Run the builder check and commit.**
   Check: the builder check exits 0 on your branch head. Quote its last line with the head's commit.

## Done

Done when the interface test fails on each changed value, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head, the paths of the part and its test, and each change you needed outside your part's folder.
