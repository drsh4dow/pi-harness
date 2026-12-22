---
name: to-tickets
description: Use when the user asks to turn a plan, spec, or conversation into one or more handoff tickets. Excludes standalone bug reports.
---

# Hand off agreed outcomes

Approval of the breakdown authorizes drafts only. Implementation needs its own request.

Before proposing tickets, read [writing good tickets](../writing-good-tickets/SKILL.md) for tracker conventions, templates, titles, evidence, body format, checks, and publication. Use the rules below for scope and acceptance.

## 1. Recover the agreement

Start with the conversation. Read any supplied plan, spec, or issue in full, including comments. Check the project for facts the handoff depends on.

Write for someone who missed the discussion. Preserve who needs what, why it matters, the evidence, non-goals, and binding constraints. Give each agreed outcome a **Done when** check with a setup, action, and exact observable result.

What explicit requirement or verified contract would a different approach break? Preserve that constraint, even if technical. If none, treat the approach and its rationale as advice. An experiment belongs in acceptance only if the user requested it as a deliverable.

Tell the recipient they can revise the design, rationale, tests, sequence, and grouping of work as evidence changes. Ask them to report material changes and why. If a discovery would change the agreement, have them bring the evidence and proposed change back for approval first.

## 2. Propose the handoff

Keep one end-to-end outcome together, however many sessions or PRs it takes. Split when someone can accept or own a distinct result separately.

If the agreed journey crosses tickets, give the receiving ticket an end-to-end check. For example, save a new address and select that same address at checkout. A preloaded address or separate checks of the two steps cannot prove the handoff.

A blocks B only if accepting B requires A's result. Name that result. This dependency alone does not restrict when work on B can start. Keep only direct blockers. Shared code and preferred order do not count.

Propose only outcomes you can describe and check without guessing. Keep unresolved work with its goal in the proposal and any related ticket. Name the missing fact or decision, what it affects, and when to revisit it. Resolve product choices that prevent acceptance before filing the affected ticket. Leave technical unknowns with the recipient.

Show the numbered proposal, blockers first. Give each ticket an ID, a title, an outcome, and acceptance checks. List direct blockers by ID with reasons, or `none`.

Workers return proposals to the primary. The primary asks the user to approve the handoff scope, ticket grouping, and any direct dependencies. Spec approval does not count. Wait for explicit approval of the breakdown before writing any files, even for one ticket. If the breakdown changes, get approval again before writing. Replanning implementation within the agreement needs no approval.

## 3. Check the approved drafts

Use the state folder the primary selected. If it or a required template is unavailable, report the gap and stop.

Keep titles separate. Write one `NN-slug.md` per ticket, starting at `01` in dependency order. Prefix each local body with exactly one line like `Blocked by: none` or `Blocked by: 01-save`.

Run all three body checks on each draft, including `check-body.ts` with the title and any applicable template. Run [the blocker check](scripts/check-blockers.ts) from this skill's directory on exactly the approved files in numbered order:

```sh
bun scripts/check-blockers.ts "$folder/01-save.md" "$folder/02-checkout.md"
```

Compare each dependency with its approved reason. Fix errors and rerun the affected checks. Return titles, paths, blockers, reasons, evidence, and check results. Never create a local tracker or assign labels. Workers stop here.

## 4. Publish only with separate permission

Only the primary with a publication grant in this session may publish. Check for duplicates. Publish in dependency order. Replace local IDs with native blocking relationships where available, otherwise use tracker references in the body. Check final bodies before sending. Read back and compare each stored title and body with the checked draft. Leave the parent issue untouched.
