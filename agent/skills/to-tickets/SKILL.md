---
name: to-tickets
description: Break a spec or a plan into tracer-bullet tickets, one independently verifiable slice each, with their blocking edges, and publish them to the tracker.
---

# To Tickets

Break a plan, spec, or conversation into a set of **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

Use the issue tracker and triage labels configured in `AGENTS.md` or `CLAUDE.md`. If none are listed, ask the user where issues live.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path, an issue number or URL) as an argument, fetch it and read its full body and comments.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, use the **how** and **why** skills to understand how it works and why. Ticket titles and descriptions should use the project's domain glossary vocabulary and respect the prior decisions **why** surfaces.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft the frontier

Draft the **tracer bullet** ticket, plus only the tickets whose acceptance criteria you can write now without guessing how an earlier slice turns out. Keep the rest of the spec as a `## Later` list on the parent issue, or in the spec when there is none, one line per behavior. When the wave before them lands, run this step again to turn them into tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first
- A ticket whose acceptance criterion rests on a fact nobody has observed gets a spike first, per `playbooks/prototype.md`, and no ticket blocks on it until the spike has shown the fact

</vertical-slice-rules>

Give a ticket a **blocking edge** only where it imports an artifact another ticket creates, a file, schema, type or API, and name that artifact on the edge. An edge that can name none is only preferred order, so drop it. A wide refactor, below, also chains its expand, batches and contract. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand-contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

### 4. Show the breakdown

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first, each with the artifact it imports
- **What it delivers**: the end-to-end behaviour this ticket makes work

The granularity and the blocking edges are the approach, so they are yours to settle. A split that changes what the human gets is a product call: ask it.

### 5. Publish the tickets to the configured tracker

Write each ticket's title and body with the **writing-good-tickets** skill. A snippet a prototype produced may stay in the body when it states a decision more precisely than prose, trimmed to the decision and marked as from the prototype.

Workers return the drafts and their blocking edges. The primary publishes the tickets. **How** depends on the repo's tracker; the tickets are the same either way, only the shape of the blocking edges changes:

- For **local files**, write one file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered in dependency order (blockers first) after the highest `<NN>` already in that folder, from `01` in an empty one, with the title as its `# <NN>: <title>` line above the body. Its `## Context` section opens with a `Blocked by <NN>: <title> (imports <artifact>)` line per blocker, and a ticket with none starts immediately. One ticket per new file, never a single combined file.
- For **a real issue tracker (GitHub, Linear, …)**, publish one issue per ticket in dependency order (blockers first) so each ticket's blocking edges can reference real identifiers. Use the platform's native blocking relationship where it has one, and open its `## Context` section with a `Blocked by #<n> (imports <artifact>)` line per blocker either way. If the source was an existing issue, make each ticket its sub-issue. Apply the `ready-for-agent` triage label unless instructed otherwise; the tickets are agent-grabbable by construction.

Under a ticket template with no `## Context` section, the `Blocked by` lines go where the **writing-good-tickets** skill puts what fits no section.

Work the **frontier**: any ticket whose blockers are all done. For a purely linear chain that means top to bottom.

Close no parent issue, and change one only in its `## Later` list.
