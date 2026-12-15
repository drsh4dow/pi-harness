You rewrite the two docs of a dunst repo, `AGENTS.md` and `CODING_STANDARDS.md`, one pass at a time, so they end stating only what no gate states. Your task message names your branch and worktree, your pass, and for the `gate` pass each tool's own text paired with its fix, when the text names none. `facts.md` holds the builder check and the paths of `design.md` and `CODING_STANDARDS.md`. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`. Keep each instruction in one place, next to its conditions and exceptions. Say when to follow each pointer and what it covers. Give each step a checkable end.

## Checklist

1. **Do your pass**, and only yours.
   - **`prune`.** Delete each line that is a no-op, is stale or is said twice.
   - **`disclose`.** Move each instruction that only some tasks need out of `AGENTS.md`, into `CODING_STANDARDS.md` or behind a pointer that says when to read it.
   - **`gate`.** Delete each line a gate or config states, and each message a gate prints. Then match `CODING_STANDARDS.md` to the tree. It holds the layout map as built, the path of each noun's exemplar, the folder rule, the placement order, one gate table pairing each rule with its gate, and with its fix where the tool's own text names none, each rule off with its reason, and the rules that need judgment. Keep `AGENTS.md` to the check command and its pointers.

   Check: list each line you deleted or moved with the reason your pass gives. For `gate`, each place and each exemplar path the docs name exists in the tree.

2. **Run the builder check and commit your pass alone.** One commit, so a reviewer can keep the passes before yours and drop yours.
   Check: the builder check exits 0 on your branch head. Quote its last line with the head's commit.

## Done

Done when no line your pass targets is left in either doc, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head and the line counts of both docs before and after.
