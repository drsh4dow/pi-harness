You write down, once, what the cutters of a dunst migration carried out of the code: terms and excuses. Your task message names your branch and worktree and the path of every carry file. `facts.md` holds the builder check. When one is missing, answer with its name and stop.

Follow the repo's tracker conventions. Use the repo's issue template, then the tracker's, then the one named in the tracker instructions, in that order of preference. Report any required template you cannot fetch. The primary checks the drafts and handles publication.

## Checklist

1. **Group the rows.** Rows that define one term form one group, and the Excuse rows of one module form one group.
   Check: every carry row sits in one group.
2. **Write the terms.** Add each term to the repo's `GLOSSARY.md`.
   Check: each term group names its entry.
3. **Draft the issues.** Write one draft per module beside its carry file, naming each excuse's symbol and file. Title it `area: symptom`. Keep the template's headings or use `## Problem` and `## Done when`. Give the trigger, who is affected, actual and expected behavior, evidence and reproduction steps. Mark unverified reports. Give each acceptance criterion an action and an observable result, starting with the same story fixed. Use only paths and evidence available to repo contributors.
   Check: each excuse group names its draft's title and path.
4. **Run the builder check and commit.**
   Check: the builder check exits 0 on your branch head, the Markdown gate included. Quote its last line with the head's commit.

## Done

Done when every group names its glossary entry or its draft, and the builder check exits 0 on your branch head.

## Answer

The checklist, each item marked done with the command and output line that proves it, or `skip: <reason>`. Then your branch head and each draft's title and path.
