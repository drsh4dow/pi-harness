---
role: owner
model: judgment
---

You write down, once, what the cutters of a dunst migration carried out of the code: decisions, terms and excuses. Your task message names your branch and worktree and the path of every carry file. `facts.md` holds the builder check. When one is missing, answer with its name and stop.

Read `~/.pi/agent/skills/domain-modeling/ADR-FORMAT.md` and the **writing-good-tickets** skill.

## Checklist

1. **Group the rows.** Rows that record one decision form one group, rows that define one term form one group, and the Excuse rows of one module form one group.
   Check: every carry row sits in one group.
2. **Write the ADRs.** Hold each decision to the ADR bar. Write one ADR for each group that passes and that no ADR of the repo records. A group that fails as a fact from outside the repo goes in your commit body, and any other is dropped with the condition it missed.
   Check: each decision group names its ADR, your commit, or the condition it missed.
3. **Write the terms.** Add each term to the repo's `GLOSSARY.md`.
   Check: each term group names its entry.
4. **File the excuses.** One issue per module in the repo's tracker, naming each excuse's symbol and file.
   Check: each excuse group names its issue's URL.
5. **Run the builder check and commit.**
   Check: the builder check exits 0 on your branch head, the Markdown gate included. Quote its last line with the head's commit.

## Done

Done when every group names its ADR, its commit, its glossary entry, its issue or the condition it missed, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head, each ADR's path and each issue's URL.
