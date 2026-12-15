# Finish the migration

## 7. Close

Start these three tracks in one turn:

- One [`copy-scout`](roles/copy-scout.md) reader for the whole repo. Send all map places and the state folder's `copies.tsv` as its rows file. For each home it identifies, start one [`mover`](roles/mover.md) with step 5's inputs, using the real copies assigned there as its parts.
- One [`carry-builder`](roles/carry-builder.md) for all terms and issue drafts. Send every `cuts/<module>/carry.tsv` path.
- Three [`doc-builder`](roles/doc-builder.md) workers on one branch, one per pass: `prune`, `disclose`, `gate`. Start each after the previous one answers. Send each its pass and require a separate commit. For `gate`, include every gate scout's quoted message and fix.

Check each issue draft against the evidence and tracker template. Give a fresh reviewer only the title and body to spot missing evidence or unclear checks. Fix gaps and search the tracker for duplicates. Hold drafts missing a required template or product decision. Only with user authorization, update matching open issues or file new ones, read them back against the drafts and record URLs. Otherwise return the drafts.

Fold branches as they return, using step 5 for movers. Run the full check on the final tip.

**Done when** each real copy has one home, each carry row names its entry or draft, all three doc commits have folded and the full check exits 0.

## 8. Probe and hand back

Follow [`references/probes.md`](references/probes.md). Use a fresh mover for exemplar faults and a fresh doc builder on the `gate` pass for doc faults. If no builder's fix holds for a gate, record the fault and probe diff under `## Waiting on you`.

After every probe passes, compare every pin on the tip one last time. Run the finish command and commit the result. On a fresh clone of that tip, rerun step 1's measure command with the new roots and the check as its only run. Save the after JSON. This is the final full check.

Only with user authorization, open any remaining PR the approved landing calls for. Report:

- Before and after: source and test lines, comment share, check seconds against budget, any remaining overrun and counts per rule.
- Layout map as built, exemplar paths, gates and messages, rules off and kept values with reasons, real copies and homes, surviving registries.
- Issues filed, bugs builders found and preserved, each probe prompt and result, and the chosen landing.

**Done when** each prompt's latest probe passes all five points, the full check exits 0 on a fresh clone of the tip without baseline files and the report covers every item, including any budget overrun.
