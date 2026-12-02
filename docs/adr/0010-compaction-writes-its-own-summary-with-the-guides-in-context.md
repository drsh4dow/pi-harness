# Compaction writes its own summary, and the summary carries the guides that were in context

A compaction dropped every guide body the agent had read, and nothing put them back. A retro of two 24-hour sessions with 507 delegates found 188 guides in context before 11 root compactions and 1 after, and 861 before 54 delegate compactions and 15 after. One root ran about 13.8 hours with 0 or 1 guide in context. A "reload after compaction" line in `STATE.md` failed at the next compaction in both sessions. pi's own summary prompt carries every earlier summary into the next, and that root's summary grew from 27,134 to 193,845 characters.

So the harness writes the summary itself, in the root and in every delegate. The summary brings back the guides that were in context, read fresh from their files, up to a budget, and lists the rest to read again. It carries the work's anchor whole, a root's `STATE.md` or a delegate's task message, with an owner's steps file after it (ADR 0033), and a narrative of only the open work, so it no longer grows with each compaction. One handler does all of it, because pi keeps only the last handler's result.

## Considered options

- **Send the guide bodies as a message after the compaction.** Rejected. Inside an active run the message becomes a steer, and a trace of pi 1.5.2 found paths where it arrives a turn late, misses a virtual model's call, or costs a turn the run would not have taken.
- **Prepend the bodies on every request.** Rejected. It persists nothing, so the context label (ADR 0003) would show none of the guides the model sees, and its coverage of every request path is unproven for virtual models.

## Consequences

- A summary that restores guides costs about 20,000 to 30,000 tokens, which the guide budget caps.
- The harness owns the summary prompt and its quality. When the summary call fails, the harness still writes its own summary, since pi's default would restore no guides.
- A hook's result makes pi drop the read and modified file lists from the compaction, so the harness carries them itself.
- Every compaction of a root with a state folder carries `STATE.md` whole, so its size costs context each time. Since ADR 0033 it is the work's one memory file, steps and waiting items included.
