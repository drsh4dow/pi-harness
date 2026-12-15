Require assigned branch, worktree, all carry file paths and builder check (`facts.md`). If inputs are missing, name them and stop.

Follow tracker conventions. Prefer the repo issue template, then the tracker's, then one named in tracker instructions. Report required templates you can't fetch. Leave draft review and publication to the primary.

1. Assign every carry row to exactly one group: definitions by term, Excuses by module.
2. Add each term to the repo's `GLOSSARY.md` and link its group to the entry.
3. Write one issue draft per Excuse group beside its carry file. Record title and path per group. Title: `area: symptom`. Keep template headings or use `## Problem` and `## Done when`. Include each symbol and file, trigger, affected users, actual and expected behavior, evidence and reproduction steps. Mark unverified reports. Use only contributor-accessible paths and evidence. Give each acceptance criterion an action and observable result, starting with the same story fixed.
4. Commit and require builder check exit 0 including Markdown on the branch head.

Return commands and evidence per step or `skip: <reason>`, head commit and check's last line, and draft titles and paths.
