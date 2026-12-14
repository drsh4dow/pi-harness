---
name: swarm
description: "About to start three or more workers in one group, or asked to swarm: review lanes, verification, audits, research across areas, or a race on one brief, merged into one report."
---

# Swarm

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Honor the user's model choices. Otherwise prefer `astra` for implementation and verification, `neon` for cuts and optimization, and a fresh `opus` worker for independent review. If the review must come from another family, choose one that did not edit the change. For a model race, name each arm's model up front.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Start the workers in parallel with distinct names and the same `group`. Give each its chosen `model` and set `cwd` to its worktree. Use the current checkout only when the worker needs access to something on the user's computer.

When a worker must start from a non-default pushed branch, create its worktree from that branch.

Make each `message` stand alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first, each with the line that makes it count per **principle-triage-findings**.

If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
