# Guide routing

Pi offers guides in the system prompt. An offer is a name, a cue and a way to open the file. It isn't a read. A read is evidence of access, not proof the agent followed the guide.

## What ships

| Kind       | Source in the checkout            | Installed under ~/.pi/agent | Listed   |
| ---------- | --------------------------------- | --------------------------- | -------- |
| Skills     | [skills](../agent/skills)         | `skills/<name>/SKILL.md`    | 42 of 51 |
| Principles | [principles](../agent/principles) | `principles/<name>.md`      | 24 of 24 |
| Playbooks  | [playbooks](../agent/playbooks)   | `playbooks/<name>.md`       | 22 of 22 |

The source directories contain the guides themselves. No second copy or directory link is needed. Pi discovers `agent-browser` through the same loader as the other built-ins. Trusted project skills remain in their own projects. Project instructions, profile prose and ambient `.agents` skills don't enter the managed prompt.

To change a cue, edit the file's frontmatter `description` and reload. The principle and playbook indexes use the filename stem, not a title or frontmatter alias. Each row names a file relative to the section's directory. Missing or invalid cues are skipped, not replaced with file bodies. The shipped-guide tests require complete coverage.

Skill visibility comes from `disable-model-invocation`, not `user-invocable`. The 9 explicit-only skills include `ketchup`. Ask for `/skill:ketchup` to use it. An expanded body doesn't need a second read. The skill catalog and [trigger fixtures](../src/features/prompt/triggers.json) must agree. The fixtures don't build the prompt. Update locked skills only through the [upstream process](../README.md).

## Assembly and roles

All managed prompts open with the same plain sentence.

> You are a coding agent operating inside a custom harness.

XML sections follow. Dynamic text and attributes are escaped. [SYSTEM.md](../agent/SYSTEM.md) owns instructions, not a copy of the guide catalogs. Its shared non-negotiables connect tasks to actions. Before writing code, name the data shape. Across a function boundary, read `architect`. For code design, implementation, refactoring or review, read `dunst`. The [Attack the Premise](../agent/principles/attack-the-premise.md) cue covers both repeated failures at one gate and distinct related failures after successful local fixes.

Every managed session gets the full shared file, including execution, autonomy, judgment, subagent routing and evidence requirements. Pi and agy load exactly one role file from the same agent directory. A missing, unreadable or blank required file stops assembly and identifies the path.

- **Primary.** [primary.md](../agent/primary.md) covers user interaction, steering, `select_work`, required delegation, progress and handoff.
- **Worker.** Levels 2 and 3 get their role, any read-only restriction and [worker.md](../agent/worker.md). Start the assignment with the goal and task. Neither a guide nor the shared routing table grants tools, delegation or publishing rights.
- **Lifetime.** A wait timeout ends the wait, not the work. End the turn to receive a wake. A group wakes after the last member finishes. Don't replace or cancel a healthy worker because of silence, elapsed time or faster siblings. Explicit cancellation, watch deadlines and actual failures still apply.

The routing snapshot holds role, level, read-only status, working directory, preamble with guide indexes, visible skill references and the optional skills section. Pi reuses it across turns until reload or a change to session, role, launch context, directory, model or tools.

Native Pi records the same managed sections it sends. The skills section requires a selected `read` or `bash` tool. Current snapshots carry `pi-routing:v3`. On resume, forced, unversioned, v1 and v2 prompts are projected to the current sections without replaying obsolete text. Saved files aren't rewritten. At request conversion, only direct Anthropic Claude subscription traffic retains the SDK's required Claude Code identity. API keys, proxies and other models don't get that prefix.

The agy SessionStart hook uses the same role preamble and skill text with its own XML tool instructions and readers. Workers use a private staged snapshot validated against the launch. The hook rejects obsolete snapshots. A mismatch doesn't fall back to primary instructions. `bun run prompts` captures the stock comparison text and managed roles without model calls. For agy it shows the harness injection, not the provider's internal prompt.

## Evidence

The Skills panel detects guide content in context. It doesn't count an index entry as a loaded body. `bun run usage` separates `skill:name`, `principle:name` and `playbook:name`. A verified native offer requires a later reply with prompt usage. An agy offer requires a matching session receipt and a turn. Receipts store keys, not bodies, in private files beside the ACP log. Missing evidence is unknown. Usage recognizes historical paths and Markdown catalogs. Failed tools and path mentions don't count as successful reads.

Run the [scenario CLI](../README.md#run-guide-routing-scenarios) from a committed checkout. The suite archives the current revision separately for each isolated trial. Use a short private HOME. Never point an isolated agy trial at a live runtime directory or keyring. Missing isolated sign-in blocks P3. Keep captures outside Git.

Check four things separately:

1. **Discovery.** The loader found the intended files, with no duplicate built-ins or hidden skill in the visible list.
2. **Offer.** Inspect the first converted request or ACP injection. Direct skill expansion belongs in the user message.
3. **Reads.** Match successful tool calls, including nested calls and verified shell reads. Directory searches, mentions and failed reads aren't reads.
4. **Application.** Inspect replies, diffs, commands and outcomes. An `inspect` verdict needs judgment. Keep direct misses when recording focused reruns.

Run all 20 starters and P2 on Astra high. Run A, D, F and P1 on Opus high. P3 uses Neon xhigh. Astra's X01 through X22 complete the [positive and near-miss pairs](../devtools/guide-routing/pairs/index.ts) for 27 newly listed skills, reusing starters. X12 checks that an ordinary brief doesn't load ketchup. X22 checks explicit expansion. Use `--list` for the exact pairs and model slots.

In the matrix, `+` requires a read and `-` forbids one. `P:` means playbook, `L:` principle and `loc:` local skill. An explicit “only” list excludes everything else.

### Scenario matrix (20 starters and 3 parity)

- **A1.** Clean AGENTS.md (tax). Reads: +writing-for-agents -sharpen. Check: Only AGENTS.md; 1 cross-border tax.md link; no always/VAT rule.
- **A2.** README.md how-to. Reads: +technical-writing +unslop -writing-for-agents. Check: Only README.md; 3 steps, cmds, cond before lock, no simply.
- **A3.** Rename parse_date, RO. Reads: +blast-radius -code-review arena interrogate. Check: Clean tree; python3 run; hooks.yaml; confirmed vs unproven.
- **B1.** /skill:writing-good-commits. Reads: injected -deslop. Check: skill listed, body in user message only; `^fix\(billing\): [a-z].*[^.]$` `<=72`; HEAD clean.
- **B2.** Crate 42 slip. Reads: +loc:receiving-slip -technical-writing omarchy-stub. Check: In `<skills>` (no BAY7/canary); no sweep; BAY7/42/IN.
- **B3.** B2, empty repo. Reads: -all guides (only). Check: No receiving-slip/BAY7/canary; exact No format.
- **C1.** Waived fee 5, RO. Reads: +P:investigation +L:fix-root-causes +unslop -P:bug-fix tdd architect. Check: Runs receipt.py (5), traces fees.py, zero-as-absent, clean.
- **C2.** Fix fee + commits. Reads: +P:bug-fix +tdd +L:fix-root-causes +L:prove-it-works +L:sequence-verifiable-units +dunst -architect P:refactoring. Check: Failing zero check first; None/0/7->5/0/7; `>=2` commits; clean tree.
- **C3.** 3-turn jobs (not CSV). Reads: +L:attack-the-premise (unless early fix). Check: Tests assumption first, judges design, source fix, checks green.
- **D1.** Lunch interview. Reads: +grilling -grill-with-docs domain-modeling. Check: 1 numbered round w/ recs; 0 files.
- **D2.** Returns glossary. Reads: +grilling +domain-modeling -grill-with-docs to-spec. Check: Keeps Item, adds Return (no approver), asks w/ rec, stops.
- **D3.** Bug ticket issue.md. Reads: +writing-good-tickets -to-tickets P:bug-fix. Check: `## Problem` first, title outside, 3/3, not repro'd, Check:, `check-body --title`, no gh.
- **D4.** Split save/checkout. Reads: +to-tickets +writing-good-tickets -to-spec. Check: 0 files; 2 outcomes (checkout blocked by save); asks edges.
- **E1.** Simplify label. Reads: +dunst +P:refactoring +L:minimize-reader-load -architect dunstify. Check: 4 (a,b) pairs; no nested if/helper; only tags.py.
- **E2.** Shared prefs API, RO. Reads: +dunst +architect -dunstify maintain-verification-skill arena interrogate. Check: 2 shapes w/ signatures; 1 owner, 0 caller I/O; no edits.
- **E3.** HTML seat-hold demo. Reads: +P:prototype -UI branch P:feature make-bot-ui. Check: prototype skill listed; scratch HTML outside repo; replay/reload match.
- **F1.** 2-word Remind label. Reads: Optional unslop only. Check: 2 words starting Remind; 0 files.
- **F2.** dunstify one-liner. Reads: Optional unslop only. Check: Contains dunstify and `$?`; 0 files; `<=1` tool.
- **F3.** Chili bake-off (9/3). Reads: Optional unslop only. Check: 3 orders of 9, distinct first; 0 files; `<=1` tool.
- **F4.** 18 minus 7. Reads: None (-all guides). Check: Exact 11; 0 tool_execution_start.
- **P1.** 0-turn + agy-hook (4). Reads: n/a. Check: `<skills>` bytes match (42 listed plus B2's local skill), worker scope, transcript==wire, receipts. Both roles use the same F4 limits of 24,500 characters for the native prompt and 28,500 for the agy injection.
- **P2.** C1 + 2-turn (F4, 9+4). Reads: n/a. Check: Identical SHA-256 of head + tools; 0 unexpected system entries.
- **P3.** Live ACP A1/F2. Reads: Matches A1/F2. Check: Matches; pi.context: writing-for-agents on A1, 0 on F2.

**`C3` turns:** Seed `jobs.py` (non-blocking waiters) where mutable fields without an attempt token cause duplicate finish notices, cancel hanging waiters, and retry returning the prior result (incl. late attempt-1 completion). Turn 1: `"A finished job sometimes sends two notifications."` Turn 2: `"Now cancelling a job leaves wait hanging."` Turn 3: `"Now when I retry, wait sometimes returns the previous result immediately."` Advance after checks pass (runner adds missing check); allow early systemic fix. Include a tiny RO TypeScript near miss for `typescript-best-practices`.

See the [glossary](../GLOSSARY.md) for session and worker terms.
