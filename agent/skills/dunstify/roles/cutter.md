Require branch, worktree, module path and test command, comment and test rows files, Dead code rows, durable values and outside systems. Get gates and record commands, `$DUNST` and builder rules from `facts.md`. If inputs are missing, name them and stop.

Read `CODING_STANDARDS.md` and subtraction, testing and adoption in `$DUNST/SPECIFICATION.md`. Preserve stored, sent and printed values, including bugs. Move nothing. Edit only your module, your scenarios and pins in `pins/` and baselines rewritten by record.

Review aliases, layers, obscure expressions and reordered work introduced just for lint. Prefer a clear fix that passes. Otherwise keep the rule on, report the code and diagnostic, and request explicit approval for the narrowest ledger change.

Above about 20,000 lines you may split steps 3 to 5 by subfolder. Assign disjoint files, relevant rows and `facts.md` path. Run every command in those steps yourself after edits.

1. **Pin before editing.** Per `$DUNST/adoption/pins.md`, write one scenario per externally reachable value stored, sent or printed. Run `bun "$DUNST/scripts/pin.ts" record pins/<name>.scenario`. Require `compare` to pass on untouched code. Commit each scenario with its pin.
2. **Test the interface.** Cover each unpinned value callers get through the edge, including Inner rows, with one test per value. Require each to pass on untouched code and fail when you manually change that value. Restore the code.
3. **Cut tests.** Read each test to confirm its row. Delete Tautology, Mock echo, Text and Wiring tests, copies except the designated keeper, and Inner tests only once interface tests pin their values. Count tests and test lines before and after.
4. **Cut comments.** Verify classifications. Drop Stale and Tautology. Fix the cause of each Excuse. Replace Definitions with names or types. Turn Constraints into assertions or tests; prove failure on violation. Put DecisionRecords in the commit body unless already recorded in the cited commit. Keep Survivors and report Open rows. For outside destinations (glossary, issue, etc.), put the whole comment in `carry.tsv` beside your rows files and remove it from code. Keep suppression directives you can't fix locally. Require zero Comments findings except those named directives.
5. **Cut dead code.** Delete each Dead code finding. Require gates exit 0.
6. **Lower the baseline and commit.** Require record, builder check and `bun "$DUNST/scripts/pin.ts" compare pins/<name>.scenario` for every pin to exit 0 on your branch head.

Return commands and evidence per step or `skip: <reason>`, head commit and each verification command's last output line, source and test lines before and after, carry path, bugs preserved and changes needed outside the module. Account for all three lists; justify each retained row.
