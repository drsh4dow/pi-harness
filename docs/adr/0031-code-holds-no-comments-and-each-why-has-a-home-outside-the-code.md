---
status: accepted
---

# Code holds no comments, and each why has a home outside the code

Amended in part by ADR 0032.

A source file holds no comment but a `/// <reference` line or a license header at the top of the file. `tools/ast-grep/rules/no-comments.yml` fails `bun run check` on any other, and its message is the one list of where a why goes.

The ban came with the bans on APIs that need an owner, and for the same reason. Agents copy the nearest example, so one comment teaches the next agent to write another (6cfe0005). The check passes no directive and no doc comment (4e4c9b60).

Deleting a comment loses what it said when it states a constraint or a decision. So the no-comments skill routes each comment to a destination: a fix or an issue for an excuse, a name, a type or a glossary entry for a definition, a test or a type for a constraint, and an ADR for a decision that passes the ADR bar (410a2600). Two destinations were missing. A claim of what must hold at one line now goes in an assertion, which checks it on every run. The reason for a choice too small for an ADR now goes in the body of the commit that makes it, where Comment Sicko used to delete it.

## Considered options

- **Delete every comment with no destination.** Rejected. A constraint or a decision is lost with its comment, and nothing records the hack an excuse defends (410a2600).
- **Let doc comments and directives through.** Rejected. A directive and a doc comment are comments like any other, and a second rule had to catch the directives the comment check passed (4e4c9b60).
