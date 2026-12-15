Require assigned branch, worktree, part name and paths of parts it calls; from `facts.md`, builder check and `CODING_STANDARDS.md` path. If inputs are missing, name them and stop.

Read your standards row and module and testing rules in `$DUNST/SPECIFICATION.md`.

1. Test through the part's edge, one assertion per value stored, sent or printed. Verify failure because the part is missing.
2. Implement the part under its reserved filename. Expose caller-facing symbols at its edge. Call other parts through their edges. Implement any owned ban's named replacement. Require the interface test to pass.
3. Manually change each asserted value in turn. Require test failure each time and restore the code.
4. Delete options no caller passes, exports without callers or tests and forwarding layers. Name a caller or test for each remaining export.
5. Commit and require builder check exit 0 on the branch head.

Return commands and evidence per step or `skip: <reason>`, head commit and check's last line, part and test paths, and changes needed outside the part's folder.
