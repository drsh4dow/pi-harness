---
when: Recording an architecture decision (ADR) or a design's reasoning, or updating docs after an API or feature change.
---

### Documentation and ADRs

**Write down the why the code cannot hold, in the place this repo already keeps it.**

1. **Find the repo's convention.** Read the existing ADRs, any ADR tooling or config such as an `.adr-dir` file, and the project instructions. Continue their directory, markup, numbering sequence, filename pattern and heading set. When the evidence conflicts, report the conflict and start no second scheme. With no convention, write the ADR in the format of `~/.pi/agent/skills/domain-modeling/ADR-FORMAT.md`.
2. **Apply the ADR bar.** Write an ADR only for a decision that passes the bar in `~/.pi/agent/skills/domain-modeling/ADR-FORMAT.md`. That file also says what happens to an ADR the code has moved on from.
3. **Keep the why out of the code.** Write no code comment, doc comments included. The comment gate's message names where a why goes, and the **no-comments** skill routes a comment that remains.
4. **Document a public API where the repo keeps its contracts**, such as an OpenAPI spec, a docs site or the README. The types carry the signature.
5. **Change the docs in the same change as the behavior.** Update setup steps, commands, user-facing docs and agent rules files such as `AGENTS.md` or `CLAUDE.md`. Describe the current state, not the history of the change.
6. **Review the prose** with the **unslop** and **technical-writing** skills. Clearer wording keeps the decision and its limits.
   - Mark what must survive the edit, such as names, numbers and units, commands, paths, links, conditions, trade-offs and uncertainty. Check each against the code and the decision context, and flag what you cannot back.
   - Replace an unsupported claim with nothing, never with an invented example or a stronger guarantee.
   - Compare the edit with the original. Restore each lost qualifier, and run each command the doc shows.

Done when each decision that passes the bar has an ADR, every doc the change touched describes the new behavior, and each command in those docs ran.
