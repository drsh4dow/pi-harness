---
name: to-spec
description: "Write settled decisions as a spec or PRD with acceptance criteria."
---

This skill takes the current conversation context and codebase understanding and produces a spec. Do NOT interview the user; just synthesize what you already know.

Use the issue tracker and triage labels configured in `AGENTS.md` or `CLAUDE.md`. If none are listed, ask the user where issues live.

## Process

1. Check current behavior in the code and past decisions in commits and PR discussions. Use the project glossary where available.

2. Sketch out the seams at which you're going to test the feature. Existing seams should be preferred to new ones. Use the highest seam possible. If new seams are needed, propose them at the highest point you can. The fewer seams across the codebase, the better - the ideal number is one.

3. Write the spec using the template below, and keep it in the work's state folder. When authorized, the primary publishes it to the project issue tracker with the `ready-for-agent` triage label. Workers return the spec's path.

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## Acceptance Criteria

The checks that show the destination is reached. Each is one behavior and how to run or observe it, in the user's words where they gave them.

## Constraints

Only what binds whoever builds it:

- One-way doors: a schema, a wire format, a public contract.
- Choices the human made, in their words.
- The seam the acceptance criteria are checked at, from step 2.

The rest of the approach is the implementer's.

## Out of Scope

A description of the things that are out of scope for this spec.

</spec-template>
