# Finish the migration

## 7. Close

Start three tracks in one turn:

- Send one [`copy-scout`](roles/copy-scout.md) all map places and the state folder's `copies.tsv` path. Start one [`mover`](roles/mover.md) per identified home with step 5's inputs and that home's real copies as parts.
- Send one [`carry-builder`](roles/carry-builder.md) every `cuts/<module>/carry.tsv` path for terms and issue drafts.
- Run three [`doc-builder`](roles/doc-builder.md) workers sequentially on one branch, one pass and commit each: `prune`, `disclose`, `gate`. Send each its pass; for `gate` include every gate scout's quoted message and fix.

Check drafts against evidence and tracker template. Give a fresh reviewer only title and body to flag missing evidence or unclear checks. Fix gaps and search for duplicates. Hold drafts missing a required template or product decision. Only with user authorization, update matching open issues or file new ones, read them back against drafts and record URLs. Otherwise return drafts.

Fold branches as they return, using step 5 for movers. Verify one home per real copy, an entry or draft per carry row, all three doc commits folded and full check exit 0 on the final tip.

## 8. Probe and hand back

Run [cold probes](references/probes.md). Assign exemplar faults to fresh movers and doc faults to fresh doc builders on the `gate` pass. If no builder's fix holds for a gate, record fault and probe diff under `## Waiting on you`.

Only after every latest probe passes all five criteria, compare every pin on the tip again. Run finish and commit. [Verify restored native and project checks](framework/adoption/turbo.md#prove-coverage) without baselines. On a fresh clone of that tip, install from lockfiles and repeat step 1's measurement with new roots and the full check as the only run. Require the check to exit 0 and save the after JSON.

Open remaining approved PRs only with user authorization. Report:

- Before and after: source and test lines, comment share, check seconds against budget, remaining overrun and per-rule counts.
- Layout as built, exemplar paths, gates and messages, rules off and kept values with reasons, real copies and homes, surviving registries.
- Issues filed, bugs found and preserved, each probe prompt and result, chosen landing.
