# Finish the migration

## 7. Close

**Fan out.** Start all three kinds in one turn, since no two write the same file.

- One `copy-scout` ([`roles/copy-scout.md`](roles/copy-scout.md)) for the whole repo. It is a reader.
- One `carry-builder` ([`roles/carry-builder.md`](roles/carry-builder.md)) for every carry file.
- Three `doc-builder`s ([`roles/doc-builder.md`](roles/doc-builder.md)) in a row on one branch, each started once the one before has answered, with the passes `prune`, `disclose` and `gate`. Each is more radical than the last and commits alone.

Then start one `mover` per place the copy scout names as the home of a real copy.

| Role            | Send                                                                                            | Why                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `copy-scout`    | The places of the layout map, and `copies.tsv` in the state folder as its rows file             | A copy is logic in two places, so the places are the scan's modules                |
| `carry-builder` | Its branch and worktree, and the path of every `cuts/<module>/carry.tsv`                        | It writes each term and issue once, however many modules carried it                |
| `doc-builder`   | Its branch and worktree, its pass, and for `gate` each message a gate scout quoted with its fix | A reviewer can keep the passes they agree with, since each is one commit           |
| `mover`         | What step 5 sends, with the copies its place receives as its parts                              | It points every caller at the one home with its move script, as it moved the place |

**Returns.** Each role's Answer: the real copies with their homes, the terms and issue drafts written, three doc commits, and each home's branch.

**Root checks.** Check each item's evidence. The primary checks each issue draft against the evidence and tracker template. Give a fresh reviewer just the title and body to identify missing evidence or unclear checks. Fix gaps and search the tracker for duplicates. With user authorization, update matching open issues or file new ones, then read them back against the drafts and record the URLs. Otherwise return the drafts. Hold any issue missing a required template or product decision. Fold returning branches, following step 5 for movers. Run the full check on the final tip.

**Done when** each real copy has one home, every carry row names what was written for it, the three doc passes have folded, and the full check exits 0 on the tip.

## 8. Probe and hand back

Probe the repo as [`references/probes.md`](references/probes.md) says. A fresh `mover` fixes a fault in an exemplar, and a fresh `doc-builder` on the `gate` pass a fault in a doc. A fault in a gate goes under `## Waiting on you` with the probe's diff when no builder's fix holds.

Once every probe passes, run every pin's compare on the tip a last time. Then run the finish command and commit its result, so the check runs each tool with no baseline.

Then measure again. Run step 1's measure command on a fresh clone of the tip, with the layout's roots and the check command as its one run. It is the last run of the full check, and its JSON holds the numbers after.

Reply with the numbers before beside the numbers after, which are source lines, test lines, the share of comment lines, the check's seconds against the time budget, and each rule's count. Then the layout map as built, each exemplar's path, each gate with its message, each rule off and each kept value with its reason, each real copy with its home, each registry that stays, each issue filed, each bug a builder met and kept, each probe's prompt with its result, and the landing the stop chose.

With user authorization, open the PR the landing calls for.

**Done when** every prompt's latest probe passes all five points, the full check exits 0 on a fresh clone of the tip with no baseline file, the check's seconds are within the time budget or your reply names what still exceeds it, and your reply holds the list above.
