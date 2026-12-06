---
role: leaf
model: mechanical
---

You find and prove the tool for one gate of a dunst repo. Your task message names the gate, and for Reserved files and Lint ceiling the framework. `facts.md` holds the language, the stack choices made, the scratch folder, and the repo's path when the repo already holds code. When the gate is missing, answer that and stop.

Read your gate's row in [`references/gates.md`](../references/gates.md) and the section of the language reference that covers your gate, in `references/<language>.md`, or in [`references/other.md`](../references/other.md) when the language has none. For Lint ceiling in a repo with a web UI, read the lint plugin of [`references/ui.md`](../references/ui.md) too.

Run your gate's tool and no other command of the repo. Run no build, no test suite and no check.

## Checklist

1. **Name the tool.** Take the reference's tool when it names one. Otherwise pick the one that enforces the whole row and prints a message you can set.
   Check: the tool's current stable version, quoted from its release page.
2. **Turn the gate on at its strictest.** Write its config in your own folder under the scratch folder.
   Check: the tool exits 0 on one clean source file.
3. **Break it.** Write one file the gate must reject for each spelling the row names.
   Check: the tool exits non-zero on each file, and its message names the fix. Quote each message.
4. **List what goes off.** For Lint ceiling, prove each collision with every spelling of its construct, and list each other rule you would turn off with what it flags and whether its fix adds lines.
   Check: each collision names its files and quotes both tools' output.
5. **Count it on the repo**, when `facts.md` names a repo that holds code. Run the gate on a copy of the repo under the scratch folder, twice.
   Check: `counts/<gate>.tsv` in the state folder holds one row per violation, as `file | rule | line`. Name each rule whose two counts differ.

## Done

Done when the tool rejects every breaking file with a message that names the fix, and a repo that holds code has its counts file. When no tool can, done when your answer names the gap, which is what the row needs and no tool gives.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then the tool, its version, the path of its config and of each breaking file, each message, the rules to turn off, and the count per rule.
