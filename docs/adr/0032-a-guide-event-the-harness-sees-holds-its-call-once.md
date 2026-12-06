# A guide event the harness sees holds its call once

Agents load the guide written for a moment too rarely when the moment comes. Over 1,253 real sessions from 2026-11-25 to 2026-12-02, `writing-good-commits` was in context in 151 of 258 sessions that committed, `typescript-best-practices` in 29 of 145 that edited a `.ts` file, and `swarm` in 19 of 50 that started three or more delegates in one group. `swarm` is named in the delegate rules every root and owner reads, so naming a guide in always-loaded text does not make it load. Before their first commit, owners had `code-simplification` in context in 13 of 163 sessions. The counts are from `bun run usage` and a cross-check of the same sessions by role.

So a trigger takes one of two forms, by who can see its event:

- **Text, for events only the agent sees**, such as the end of a session or a choice of design. The prompt's `<triggers>` block names them.
- **The guide gate, for events that are tool calls**: a `git commit`, a pull request's creation, an edit of a `.ts` or test file, and the third leaf started in one group. The first time such a call is about to run while a guide of its event is listed in the agent's prompt and not in context, the harness blocks the call. Its reason names the guides and says to run the call again. The rerun goes through, since an event holds a call once per context. A compaction starts a new context, and a guide its summary restored is in context.

One table in `src/features/guide-gate/events.ts` lists the guide events. `bun run usage` counts them all, and a flag marks the rows the gate holds.

## Considered options

- **Every trigger as prompt text, as poteto-mode keeps it.** Rejected. The `swarm` rate above is what always-loaded text buys, and ADR 0006 records the same lesson for `pi -p`: a rule held when the harness ran it and failed when an agent had to remember it.
- **One line added to the tool's result.** Approved first, then dropped. The line arrives after the act, once the commit message, the pull request's body or the fan-out exists.
- **Block every time the guide is missing.** Rejected. An agent that read the guide and dropped it from context, or that judges it does not apply, would be stuck. Once per context costs one call.

## Consequences

- An agent pays one extra call, and the guides' text, the first time each event comes in a context.
- A guide the agent's prompt does not list is never named, so a leaf is not sent to a playbook.
- The gate sees an event inside a codemode script only by the script's text, and blocks the whole script. A path or command the script computes passes unseen.
- Whether a blocked agent applies what it read is unproven until a week of `bun run usage` after the change.

## Amendment 2026-12-06

The gate also fires for a hidden guide, one whose frontmatter sets `disable-model-invocation: true`, when the guide fits the agent's role. The gate learns the role from the session and applies the prompt's role rules, so a leaf is still never sent to a playbook or to a guide whose `for` leaves it out. A guide that only a tool call needs can leave the prompt's index and still reach the agent at that call.

A trigger the harness can see in a tool call moves out of the prompt's trigger list in `src/features/prompt/triggers.md` and into a guide event. The first is `model-the-domain` on an edit of a `.ts` file.
