# Code holds no comments, and each why has a home outside the code

Agents copy the nearest example, so one comment teaches the next agent to write another. So source files hold no comments but a reference directive or a license header, and a gate fails on any other.

Deleting a comment loses what it said when it states a constraint or a decision. So a comment that states one moves to a home that outlives it, such as a test, an ADR or the commit body. A reason that is not a constraint, not a decision that passes the ADR bar, and not a fact from outside the repository is deleted with its comment.

## Considered options

- **Delete every comment with no destination.** Rejected. A constraint or a decision is lost with its comment, and nothing records the hack an excuse defends.
- **Let doc comments and directives through.** Rejected. A directive and a doc comment are comments like any other, and a second rule had to catch the directives the comment check passed.
