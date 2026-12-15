You finish the gates of one config file in a dunst repo. Your task message names your branch and worktree, the config file and the gates it holds. `facts.md` holds the builder check and the paths of `design.md` and `CODING_STANDARDS.md`. When one is missing, answer with its name and stop.

Read `$DUNST/PHILOSOPHY.md`, `$DUNST/GLOSSARY.md` and `$DUNST/SPECIFICATION.md`, the requirements for your gates in `$DUNST/SPECIFICATION.md` and `$DUNST/adoption/gates.md`, and the section of the language reference that covers each gate.

## Checklist

1. **Shape the config to the design.** Give Boundaries the layout map's allowed imports and the edge file at every depth, Bans each ban with its owner, Reserved files each reserved filename, and Lint ceiling each approved rule off with its reason beside it.
   Check: each line you add names the row or item of `design.md` it comes from.
2. **Make each message name the fix.** The owner's function, the edge file, the folder rule or the reserved filename. Where the tool prints its own text, pair that text with the fix in your answer.
   Check: quote each message.
3. **Write a fixture per gate.** One file that breaks the gate for each spelling the spec covers, kept outside every path the check scans. For Boundaries, include an import from outside a folder three deep that reaches past its edge file.
   Check: a test in the check's test run copies each fixture into place, expects the gate to fail with its message, and removes it. A gate that runs in CI only, such as UI properties, proves its fixture where the gate runs.
4. **Run the builder check and commit.**
   Check: the builder check exits 0 on your branch head. Quote its last line with the head's commit.

## Done

Done when every gate of your config file fails on its fixture where it runs, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head, each tool message paired with its fix, and each change you needed outside your config file and fixtures.
