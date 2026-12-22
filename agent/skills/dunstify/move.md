# Move the approved layout

When starting or resuming a migration phase, read [Survey and progress](survey.md).

## 5. Exemplars

Track each layout destination (**place**) in the state folder's `places.tsv`: contributing modules, move branch, folded status and source lines before and after.

Queue one [`mover`](roles/mover.md) per pilot place as soon as its imports fold. Send place, map row, parts and current paths, move script path `moves/<place>.sh` in the state folder, each contributing module's test command, noun exemplified or none, and existing exemplar paths.

**Fold each place as it returns.** Require the move script's result alone in the first commit, later commits confined to the place, zero baseline counts there and equal pins. On the run branch rerun the script, apply only later commits, update workspace coverage for moved projects, regenerate baseline and registries, commit the place once and run gates.

Read each exemplar in full. Send poor examples to fresh movers for their places. Correct disproven map rows in `CODING_STANDARDS.md` and `design.md` and record changes under `## Waiting on you`.

Before step 6 require all pilot places folded at zero, all exemplars accepted, full check exit 0 and equal pins on the combined tip.

## 6. Move

Queue one mover per remaining place as its imports fold. Use step 5's inputs, checks and fold procedure. Send exemplar paths for every noun in the place.

- Missing exemplar: send the noun to a fresh mover in its intended place. Read the result before restarting the blocked place.
- No fix preserves a value: disable the rule only for that file. Record date and kept value in the ledger. Add under `## Waiting on you` unless approved in step 2.

Mark a place verified in `places.tsv` only after its fold passes gates and pins. After all folds, update source and test roots in `facts.md`. Verify every old module has a place, all baseline counts are zero and the combined tip passes the full check and every pin comparison.

Continue with [Close, probe and hand back](finish.md).
