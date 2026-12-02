---
description: Refactor to ban comments in a codebase
---

Take a look at every code comment in my codebase.

Categorise each comment as:

- Tautology: simply repeats what is already visible from the code
- Excuse: many comments allow the agent to get away with a hacky implementation, which then gets propagated through the code
- Stale: references code or implementation information that is no longer relevant
- Decision Record: documents an important, non-obvious decision about the code

For each comment, take this action:

- Tautology/Stale: delete the comment
- Excuse: delete the comment and file an issue to fix the hacky implementation
- Decision Record: move it into an ADR

Once this is done:

- Create a lint rule banning comments for my codebase
- Take a ratchet approach, assuming not all comments will be deleted this PR
- Estimate for me how many lines of code we'll shed by deleting all comments
