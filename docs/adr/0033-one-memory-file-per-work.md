# One memory file per work, and a compaction carries it

A compaction dropped the conversation and gave back a narrative, the guides that were read, and `STATE.md` whole. The prompt never said so. `TODO.md` held the playbook steps and `USER_ACTION_ITEMS.md` held what waited on the human, and no compaction carried either. In 85 root sessions since 2026-11-18, 19 roots compacted 60 times. 14 of the 19 read `STATE.md` again though the summary had just handed it over, and 3 of the 60 compactions were followed by the human correcting forgotten context, once with "you will forget after compaction if there is work pending for me to do". Of 54 action items, 50 sat in files untouched for over 7 days. Owners kept no checklist at all: the playbooks workflow said "when your role keeps a `TODO.md`", and 0 of 137 owners that loaded a playbook kept one.

So each work keeps one memory file, `STATE.md`. It gains `## Waiting on you`, one bullet per thing only the human can do, added when the wait starts and deleted when the human answers, and `## Steps`, the playbook checklist `TODO.md` held. The root's prompt says what a compaction drops and what it gives back. An owner keeps its own `## Steps` in a steps file keyed by its session id beside its answer file, since owners share the state folder and the root's `STATE.md` has one writer. The owner's compaction carries that file after its task message, up to a cap. `decisions.tsv` stays as the decision trail, history no agent needs to continue.

## Considered options

- **Keep the six files and have the compaction carry `TODO.md` and `USER_ACTION_ITEMS.md` beside `STATE.md`.** Rejected. The agent would keep four files current and remember which three a compaction carries, and stale waiting items would stay as stale in the old file.
- **An owner's steps in the work's state folder, one file per owner.** Rejected. A delegate may run with no state folder, and the root's folder would fill with files no human reads.

## Consequences

- The cap on `STATE.md` rises to 24,000 bytes, since it now holds the steps. Every root compaction carries the larger file.
- The seven-label action-item format, its check and the denied-attempt citation go. A waiting item is a bold lead and a sentence.
- herdr's Trace and Actions panels read sections of `STATE.md` instead of their own files.
- State folders written before the change keep their `TODO.md` and `USER_ACTION_ITEMS.md` on disk, and nothing reads them.
- A steps file over 8,000 characters comes back as its path and a line to read it, not its text.
