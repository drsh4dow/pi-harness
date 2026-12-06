---
when: Suspending work so it can be resumed, on a pause, going offline, a pi restart, or imminent context compaction.
---

### Pause safely

**You own a clean stop. Leave a checkpoint a cold-start agent can resume from.** This is explicit only. On "keep going", "going to bed, keep going", or "don't stop", do not pause.

1. Stop at a safe boundary. Finish the current atomic step or back out of it. Start nothing new, and cancel any nested delegates.
2. Take no irreversible action to pause. No PR and no push unless you already had one out.
3. Make the work durable. Commit uncommitted edits as one clear `wip:` commit on the current branch so nothing is lost. If the tree is broken, say so in the commit body in one line.
4. Write the resume note into `STATE.md` in the state folder, per **principle-persist-at-session-boundaries**. Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, gotchas, and the guides the next agent should read. Shape it around what the user says the next session will do. Point at a show-me-your-work trail, spec, ADR, issue or commit by path or URL instead of copying it. Leave out secrets such as API keys and passwords. A delegate puts the note in its answer instead.

**Reply:** where you are in the loop, what's on disk versus still in your head (paths, no diff dumps), the commits you made and whether the tree is clean, and the first action on resume. This is a pause, not a final report.
