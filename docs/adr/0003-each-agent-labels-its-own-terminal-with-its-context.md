# Each pi agent labels its own terminal with the guides in its context

herdr-app's Skills panel shows which guides each agent's model sees now, and it has to follow `/tree` and compaction. The session file records no move of its leaf, so a herdr-app mod that reads it cannot see a `/tree` jump until the next message lands.

So pi computes the set from its own session projection, which already applies the branch, the latest compaction and context edits, and writes it to a label on the agent's own terminal. herdr-app only draws it. A label holding all 90 guides would be about 11,000 characters, and hc round-trips 20,000.

A guide counts as loaded when its text appears in what the model sees, not when a call named its path. Over 8 sessions, text matching found 14 real loads that path matching missed, such as reads of a worktree's copy, and path matching found one false load, a `grep` that named a skill file.

## Considered options

- **The mod parses session files.** Rejected. It cannot see `/tree` moves, would duplicate pi's compaction and context-edit rules in JavaScript, and would need to map each terminal to its session file.
- **One shared file that every agent writes.** Rejected. Concurrent writers need locking, and a crashed agent leaves stale rows. A label goes away with its terminal.
- **Track loads as add and remove events.** Rejected. `/tree`, compaction, context edits and `/resume` would each need their own removal rule. Recomputing from the projection needs none.

## Consequences

- A guide edited after the session started no longer matches the text loaded before the edit until `/reload`.
- An agent other than pi, or a pi outside herdr-core, has no label.
