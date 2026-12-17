---
name: to-tickets
description: "Split a spec, plan or discussion into local ticket drafts after approval."
disable-model-invocation: true
---

# Propose the slices

Read the supplied source, including comments on a referenced issue. Check current behavior in the code. Use the project's glossary and [writing good tickets](../writing-good-tickets/SKILL.md).

1. Size each slice for one session. Include every layer needed to deliver and check one behavior. Set aside work that still needs a product decision.
2. For each blocker, name what the slice needs that only the blocker supplies. Drop the edge if the slice can pass without it. Shared code and preferred order do not count. Omit blockers already required through another blocker.
3. Only when a wide replacement cannot land green in one change, add the new form beside the old. Migrate callers in green batches blocked by that addition. Remove the old form after every batch.
4. Show a numbered list, blockers first. Give each slice an ID such as `01-column`, an `area: symptom` title, the behavior, and its blockers with reasons or "none".

Stop here until the user approves this breakdown. Spec approval does not count. Write no files before approval. A worker returns the proposal to the primary.

## Draft the approved tickets

Use the state folder the primary selected. Follow writing good tickets for template selection and content. If the folder or a required template is unavailable, report the gap and stop. Write one body per slice as `<ID>.md`, with the title outside the file.

Start each local body with exactly one line like `Blocked by: none` or `Blocked by: 01-column, 02-filter`. Run all three writing good tickets checks per body, including `check-body.ts` with the title and any applicable template.

Run [the blocker check](scripts/check-blockers.ts) from this skill's directory on exactly the approved files in numbered order:

```sh
bun scripts/check-blockers.ts "$folder/01-column.md" "$folder/02-filter.md"
```

Each blocker must be an earlier file. This rules out missing blockers and cycles. Compare each remaining edge with its approved reason. Fix errors and rerun the checks. If the breakdown changes, get approval again before rewriting.

Return titles, draft paths, blockers, reasons and check results. Workers stop here. Never create a local tracker or assign labels. Approval to draft does not grant publication.

Only the primary with a publication grant in this session may publish. Follow writing good tickets for duplicates and read-back diffs. Publish blockers first. Replace local IDs with tracker relationships and check the final bodies before sending. Leave the parent unchanged.
