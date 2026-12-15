Require assigned module and rows paths, repo path and language (`facts.md`). If inputs are missing, name them and stop. No repo edits, builds, tests or checks.

Inventory every comment with ast-grep per the language guide's `Comment check` and `$DUNST/adoption/gates.md`. Include exemptions skipped by the gate. Write one row per comment: `file | line | first words | category | destination | evidence`.

Mark **Survivor** only for `$DUNST/SPECIFICATION.md` (Subtraction) exemptions: top-of-file license header, line-1 `#!`, language-required reference such as `/// <reference`, or linter config comment. Doc comments aren't exempt.

Read nearby code; trace symbols, calls and history as needed. For comments giving both meaning and behavior, judge the behavioral claim. Take the first proven match:

1. **Stale:** false claim or code that never runs. A rename alone proves nothing. Cite code checked; delete.
2. **Tautology:** adjacent name and type or glossary give the full meaning, or the comment narrates test steps or data without claiming behavior. Delete. Exclude behavior visible only in the body and meanings types omit (e.g. what `null` means).
3. **Excuse:** defends a hack in our code. Include TODOs and suppressions, even for wrong vendor types. Adapting to an unchangeable system isn't itself a hack. Propose fix or issue naming symbol and file.
4. **Definition:** a name, narrower type or glossary entry captures the full meaning. Name the replacement. Names alone can't enforce behavior.
5. **Constraint:** testable or type-checkable claim. Write the assertion or test sentence. Cite candidate tests; leave proof to the cutter. A consequence of breaking the rule still qualifies; a rejected alternative indicates a decision.
6. **DecisionRecord:** explains why this approach over another. Run `git log -L` on its lines. Cite a commit recording the choice and mark for deletion, or send the choice to the commit body.

Otherwise mark **Open** and propose a destination.

Verify category counts sum to inventory. Return one line with counts by category, lines shed excluding survivors and rows path, then each Open comment and proposed destination.
