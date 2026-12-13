---
when: Updating docs after an API or feature change, or recording why a design went one way.
---

### Documentation

**The code holds the what. The commit message holds the why.**

Hand reader copy and docs straight to one leaf on `lead`, briefed with the audience, checked facts, what to leave out, and the action readers take. Hand implementation, tests, and independent verification to `code`. When `lead` edits docs after `code` on one PR, follow `playbooks/code-review-and-quality.md` for the phase-gated review.

1. **Write the why in the commit message.** The title says what changed. The body says why when the diff cannot show it, such as an alternative you turned down, a measurement, a failure seen in a real run, or a dependency's behavior. The **why** skill reads these commits back later.
2. **Keep the why out of the code.** Write no code comment, doc comments included. The comment gate's message names where a why goes, and the **no-comments** skill routes a comment that remains.
3. **Document a public API where the repo keeps its contracts**, such as an OpenAPI spec, a docs site or the README. The types carry the signature.
4. **Change the docs in the same change as the behavior.** Update setup steps, commands, user-facing docs and agent rules files such as `AGENTS.md` or `CLAUDE.md`. Describe the current state, not the history of the change.
5. **Review the prose** with the **unslop** and **technical-writing** skills. Clearer wording keeps the decision and its limits.
   - Mark what must survive the edit, such as names, numbers and units, commands, paths, links, conditions, trade-offs and uncertainty. Check each against the code and the decision context, and flag what you cannot back.
   - Replace an unsupported claim with nothing, never with an invented example or a stronger guarantee.
   - Compare the edit with the original. Restore each lost qualifier, and run each command the doc shows.

Done when each commit body states the why its diff cannot show, every doc the change touched describes the new behavior, and each command in those docs ran.
