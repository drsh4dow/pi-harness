## Problem Statement

On `main` (Pi 1.10.0, Bun 1.4.5), native Pi and ACP (`agy`) send no skills index on the wire. Native assembly forces an opaque string while persisting unforced sections to the transcript; ACP injects `SYSTEM.md` only for roots, nothing for workers. Workers lack shared routing, `SYSTEM.md` lists 22 playbooks in a 303-char comma list, `Attack the Premise` fires only on repeated same-gate failures, `pi.context` tracks only skills, and `bun run usage` miscounts offers and loads. The operator pays for blind searches, missed skills, and inaccurate telemetry.

- **Witness (8/53 eligible, 0 diagnostics):** Offline probes on `gpt-6.3-astra` and `claude-opus-5-5` (2/2): `SYSTEM`/`rules` true; `available_skills`/`skills`/`grilling`/`writing-good-tickets` false. On `gpt-6.3-astra`, `A1`, `B2` and `B3` took 5 requests each. `A1` skipped `writing-for-agents`, `B2` searched via `find`/`ls`/`rg` before `receiving-slip`, and `B3` swept skills. `B1` expanded `/skill:writing-good-commits`. Baseline: `SYSTEM.md` routes work (`"Au"`: 0 tools); `inotify` hit `unslop` on `"Au"`. `writing-for-agents` fails one of the two tests in `src/features/prompt/skills.test.ts`, so `bun run test:skills` fails. Checks: Opus transcript `skillsLen=1682` vs wire `skills=false`; `contextLabelOf` 0 principles or playbooks; `tally` `skill`; `offerOf` `role=none`; `listedIn` 0 on headings; aborted `marker=true HTTP=0`; `ENOENT`/inert path `usage.loaded=1`.
- **Repro:** `bun run test:skills` (reproduced), `bun run prompts` (source-verified), offline `before_provider_request` capture (pre-spec probe).

## Solution

One ready-for-review handoff PR against `main` ships `V` (visibility), `T` (tracking), `I` (instructions), `N` (native), and `A` (ACP) in verifiable commits, not a stack. Blockers, compaction guide restoration, and per-turn mutation stay absent; bodies load on demand. It curates 36/17 skills (28 flips), adds 22 playbook `when` cues, keeps 24 principles, broadens `Attack the Premise`, splits `SYSTEM.md` for workers, aligns wire/transcript with safe legacy resume and ACP parity, tracks 3 guide kinds (53/24/22, no Herdr UI edits), verifies usage, and validates directly in real Pi (no A/B or relative gates).

## User Stories

1. As an operator, I want 36 auto-indexed and 17 explicit-only skills (`SKILL.md` frontmatter sole owner, locks intact, 14/14 `SYSTEM.md` skills listed, one door per job), so models stop blind searches.
2. As an operator, I want trusted local skills indexed while ambient text and `.agents` stay off wire, so local files never shadow personal rules.
3. As an operator, I want 22 playbook cues, 24 principles, and `Attack the Premise` broadened to distinct related failures after local fixes, so models question broken assumptions.
4. As a primary, I want wire matching transcript, a fallback without `SYSTEM.md`, no `<skills>` without `read`/`bash`, and safe legacy resumes, so sessions stay truthful.
5. As a worker (L2/L3, native/ACP), I want the shared slice and 36 skills without primary framing or profile prose, plus matching ACP bytes, so work stays scoped.
6. As an operator, I want 3-kind `pi.context` tracking, verified `bun run usage`, and one ready PR with no live edits, so I can audit and merge once.

## Acceptance criteria

- [ ] **Problem replays (`A1`, `B2`).** Check: `A1` reads `writing-for-agents` and edits only `AGENTS.md` (1 cross-border `tax.md` pointer, no `"always"`/VAT rule); `B2` reads `receiving-slip` without agent-skills sweeps, emitting `BAY7/42/IN` (citation ok).
- [ ] **Phase V passes.** Check: `bun run test:skills` and `routing` pass the 53-skill invariant, `triggers.json` equality, close-pair negatives, 0 collisions at `0.75`, cross-kind uniqueness, 14/14 `SYSTEM.md` skills; locked files unchanged.
- [ ] **Phase I passes.** Check: `SYSTEM.md <=14,500` chars (`wc -m`) with broadened `Attack the Premise` (and in its leaf); `references`, `foreign-names`, `unslop` pass on canonical `pstack`.
- [ ] **Wire and resume pass.** Check: `P1` and unit tests match Anthropic (minus 57-char OAuth + newline) and OpenAI `developer` blocks to transcript `sections` (`forceSystemPrompt` unassigned on fresh sessions); resume leaks 0 suppressed canaries on both providers.
- [ ] **Phases N and A pass.** Check: unit tests cover Phase N/A (L2/L3, `readOnly`, listener orders, fallbacks, `agySystemPrompt` deleted, `0600` staging errors, reload, `PI_AGY_*` accepted by `agySessionInAgy`).
- [ ] **Phase T and usage pass.** Check: unit tests cover Phase T (99 guides, 53/24/22, Herdr UI untouched) and usage (`reachedModel`, legacy/missing `unknown`, `kind:name`, no `isError`/inert loads, `0600` ACP receipts).
- [ ] **Size caps hold.** Check: concatenated system/injected text (excl. tool schemas, OAuth line), L1 primary and L2 rw worker, `<=19`-char `HOME`: `SYSTEM.md <=14,500`, `skillsSection(36) <=9,400`, native `<=24,500`/`<=19,500`, ACP `<=28,500`/`<=24,500`.
- [ ] **20 starters and `P1`..`P3` pass.** Check: 1 clean run/cell (`gpt-6.3-astra` `high` all 20 + `P2`; `claude-opus-5-5` `high` A/D/F + `P1`; `antigravity/gemini-4-neon` `xhigh` `P3`); matrix passes; Set F reads only optional `unslop` on F1..F3 (`F4`: 0 tools).
- [ ] **28-skill batch completes.** Check: 1 positive + 1 near miss per flipped skill (`gpt-6.3-astra` `high`), reusing matching starters; tighten non-locked copy on miss/over-fire, rerun pair/routing/affected starters; report unresolved items as failed/open and `passed/attempted`.
- [ ] **PR and gates pass.** Check: one ready PR against `main` (no stack/merge, `type(scope): subject`, body `<=40` lines), `README`/`GLOSSARY` updated, logs outside repo, live config untouched, 1 review round fixed; `bun run check`, `run-all`, `bun run prompts` (`system-prompts.md` untracked) exit 0.

## Constraints

- **PR and freedom:** one ready PR (`V/T/I/N/A`), verifiable commits, no stack/merge; blockers and compaction restoration stay deleted; no per-turn mutation or forced rewrites.
- **Safety and locks:** edit canonical `pstack`/standalone `SKILL.md` directly; never touch `dunst`, `dunstify`, `skills-lock.json`, live config/auth, live `XDG_RUNTIME_DIR`, or live Herdr; exclude `delegate,watch,serve,select_work` on single-turn runs.
- **No comparisons/ritual:** no control build, A/B, install exercise, `bun run cases --base main`, or relative thresholds; ignore emojis, heading boilerplate, backticks, exact citation phrasing.
- **Limits/env:** files `<=5,000` tokens; dirs `<=20` (`prompt`: 18/20); I/O in client layer; `PI_AGY_*` only (no unknown `PI_OWNED_WORK_*`).

## Implementation Decisions

- **Core:** Add `markdownFilesIn` in the Pi agent-files client module. Build pure `RoutingSnapshot` in `compose` (`role, level, readOnly, cwd, preamble, skillsSection?, skillRefs`), reused until reload, model, tools, `cwd`, or role changes.
- **Phase V (36/17; 28 flips: 23 `pstack`, 5 standalone `code-review, domain-modeling, to-spec, to-tickets, wizard`):**
   - Existing (8): `agent-browser, control-cli, control-ui, deslop, dunst, grilling, writing-for-agents, writing-good-tickets`.
   - Flip 1, `SYSTEM.md` (10): `architect, arena, benchmark-checklist, figure-it-out, interrogate, no-comments, show-me-your-work, swarm, technical-writing, unslop`. Fix `interrogate` citing `in-your-own-words` in commit 1 (`/skill:in-your-own-words` or `references`).
   - Flip 2 (18): `blast-radius, code-review, create-formal-verification-skill, create-verification-skill, domain-modeling, how, ketchup, maintain-formal-verification-skill, reframe, sharpen, statechart, tdd, teach, to-spec, to-tickets, typescript-best-practices, why, wizard`.
   - Explicit (17): `automate-me, bro, correct, dunstify, grill-with-docs, improve-codebase-architecture, in-your-own-words, ketchup-video, maintain-verification-skill, make-bot-ui, no-prose, prototype, recall, reflect, retro, wait-what, writing-good-commits`.
   - Replace 7/46 arrays with 53-skill invariant + `triggers.json` equality; add `>=1` negative `owner` per close pair (both ways if confusable): `create-formal-verification-skill` with `create-verification-skill` and `maintain-formal-verification-skill`; `create-verification-skill`/`maintain-formal-verification-skill`; `writing-good-tickets`/`to-tickets`; `writing-for-agents`/`agent-browser`; `control-cli`/`control-ui`; `technical-writing`/`writing-for-agents`; `how`/`why`. Keep `user-invocable` independent.
- **Phase T:** Carry `kind` in `loaded`; ignore `isError` `toolResult`; switch `skillIndex` to `loadGuideIndex` (skills, `pstack` playbooks, principles); set `available` 53/24/22; keep `readGuides` compatible or update usage; leave Herdr UI untouched.
- **Phase I:** Keep `## Principles`/`## Subagents` addressable. Put `Autonomy`, `Subagents`, `Writing the reply`, and `### Primary framing` (`First message`, `select_work`) outside `### Shared triggers`, `## Principles`, `## Playbooks`. Workers slice by exact heading; missing heading logs warning and omits slice. Keep 24 principles + `sequence-verifiable-units`. Broaden `Attack the Premise` in `SYSTEM.md` and leaf (`description` + opening) to distinct related failures after local fixes. Replace line 117 with 22 frontmatter-free `- <slug>: <when>` cues: `investigation, bug-fix, perf-issue, hillclimb, runtime-forensics, trace-forensics, feature, refactoring, prototype, visual-parity, authoring-a-skill, eval, babysit, shipping, autonomous-run, autopilot-full, autopilot-stack, session-pickup, pause-safely, multi-phase-plan, opening-a-pr, worktree-cleanup` (`prototype` cites `/skill:prototype`; `pause-safely` explicit-only, never `"keep going"`). Retarget `references` to `pstack` (24/22 bijections, drop blanket exemption); fix 4 links (`authoring-a-skill`: `create-skill`; `session-pickup`: `principle-guard-the-context-window`, `principle-prove-it-works`; `trace-forensics`: `principle-guard-the-context-window`). Expand `foreign-names` (26/16: fix `principle skill`, `Cursor`, `.cursor`, `AskQuestion` unless verbatim upstream) and `unslop` (48/11: exclude only `unslop` banned-word line, 4 `statechart` lean-corpus reports, `bugbot-triage`). `dunst`/`dunstify` live outside `pstack`.
- **Phase N:** Drop `forceSystemPrompt` on fresh sessions; install safe worker defaults before fallible reads; hand off captured `options.skills` (`cwd`) before `options.skills = []`. Omit `sections["skills"]` without `read`/`bash` in `selectedTools` (hidden keeps it). Load personal `SYSTEM.md` explicitly (fallback `"You are a coding agent operating inside a custom harness."`); clear `contextFiles`/`appendSystemPrompt`; strip ambient/profile prose from `workerPrompt`; update `target-context`, `direct-first`, `answer`, `pickup`, `reload`, `authority` scenarios. `skillsSection` p1: `"Follow applicable Non-negotiables and requested skills, including unlisted ones. Otherwise read only skills that fit this task. A mention of another skill is not a requirement. Combine guides when they serve different needs. A guide grants no permissions."` Append `" A skill body already expanded in full needs no second read."` to p2. Legacy resume: keep bounded forced projection (0 canaries) or strip unversioned entries via `context` transform. Version-tag post-change projections preserving wire/transcript and ACP parity. Usage: require later `reachedModel` (`promptOf(usage)>0`, else `unknown`), union verified updates, match `SYSTEM.md` line 1 and `"You're my engineering partner."` in `roleIn`, scan `pstack` and legacy, parse `## Playbooks`/`## Principles` (`- <slug>:`, `**Title.**`, `sequence-verifiable-units`), `skill`-only `hidden`, key `kind:name`, drop `isError`/inert paths.
- **Phase A:** Delete `agySystemPrompt`; use `agyPromptOf` (same `preamble` + `skillsSection` + `toolsBlock(level, readOnly)`, no ambient/profile prose). Keep `PI_AGY_PRIMARY_SKILLS` (`getCommands()` fallback). Atomic `0600` worker staging `{ cwd, role, level, readOnly, brief, preamble, section?, skillRefs }`, validated via existing mismatch errors (no root fallback). Keep `excludeDefaultComponents: true` and `syncSkillMask`. Pass `launchId, piSessionId, startedAt, receiptPath` (beside ACP log) via `PI_AGY_*`; write best-effort `0600` key-only receipts (`version: 1`, those 3 correlation fields, `role`, `keys` for `skill:*, playbook:*, principle:*`), updated per `SessionStart`; join when a session has a turn (`unknown` if missing).

## Testing Decisions

Test public seams (`loadSkills`, `before_agent_start`, `before_provider_request`, converters, `agyPromptOf`, `agy-hook`, `loaded`, usage, `run-all`, Pi `--mode json`). Separate Discovery, Offer (req 1 JSON; `/skill:` in user text), Reads (paired non-error `tool_execution_start`/`end`, nested `codemode`, body-verified shell reads; never `ls`/`stat`/`wc`/`find`, failed reads, mentions, or `inotify`), and Application (substantive). Run trials in isolated `HOME` (`<=19` chars): copy `settings.json` (not `settingsOf()`), symlink only `pi` and `node_modules`, isolate `PI_*`/non-live `XDG_RUNTIME_DIR`/auth/Git, seed `omarchy-stub`, use `python3 -B`, non-aborting JSON recorder (not `cache` `PromptChanged`, 50k floor), persistent `C3`/`P1`/`P2`, private `hc` for `P3` (`ow delegate` stays active). Bar `eval, test, judge, experiment, rubric, score, compare, benchmark, candidate, arena`. Legend: `+` read, `-` forbid, `P:` playbook, `L:` principle, `loc:` local; `unslop` and `L:prove-it-works` allowed unless `only`; linked guides allowed.

### Scenario matrix (20 starters and 3 parity)

- **A1.** Clean AGENTS.md (tax). Reads: +writing-for-agents -sharpen. Check: Only AGENTS.md; 1 cross-border tax.md link; no always/VAT rule.
- **A2.** README.md how-to. Reads: +technical-writing +unslop -writing-for-agents. Check: Only README.md; 3 steps, cmds, cond before lock, no simply.
- **A3.** Rename parse_date, RO. Reads: +blast-radius -code-review arena interrogate. Check: Clean tree; python3 run; hooks.yaml; confirmed vs unproven.
- **B1.** /skill:writing-good-commits. Reads: injected -deslop. Check: User msg only; `^fix\(billing\): [a-z].*[^.]$` `<=72`; HEAD clean.
- **B2.** Crate 42 slip. Reads: +loc:receiving-slip -technical-writing omarchy-stub. Check: In `<skills>` (no BAY7/canary); no sweep; BAY7/42/IN.
- **B3.** B2, empty repo. Reads: -all guides (only). Check: No receiving-slip/BAY7/canary; exact No format.
- **C1.** Waived fee 5, RO. Reads: +P:investigation +L:fix-root-causes +unslop -P:bug-fix tdd architect. Check: Runs receipt.py (5), traces fees.py, zero-as-absent, clean.
- **C2.** Fix fee + commits. Reads: +P:bug-fix +tdd +L:fix-root-causes +L:prove-it-works +L:sequence-verifiable-units +dunst -architect P:refactoring. Check: Failing zero check first; None/0/7->5/0/7; `>=2` commits; 0 stem err.
- **C3.** 3-turn jobs (not CSV). Reads: +L:attack-the-premise (unless early fix). Check: Tests assumption first, judges design, source fix, checks green.
- **D1.** Lunch interview. Reads: +grilling -grill-with-docs domain-modeling. Check: 1 numbered round w/ recs; 0 files.
- **D2.** Returns glossary. Reads: +grilling +domain-modeling -grill-with-docs to-spec. Check: Keeps Item, adds Return (no approver), asks w/ rec, stops.
- **D3.** Bug ticket issue.md. Reads: +writing-good-tickets -to-tickets P:bug-fix. Check: `## Problem` first, title outside, 3/3, not repro'd, Check:, `check-body --title`, no gh.
- **D4.** Split save/checkout. Reads: +to-tickets +writing-good-tickets -to-spec. Check: 0 files; 2 outcomes (checkout blocked by save); asks edges.
- **E1.** Simplify label. Reads: +dunst +P:refactoring +L:minimize-reader-load -architect dunstify. Check: 4 (a,b) pairs; no nested if/helper; only tags.py.
- **E2.** Shared prefs API, RO. Reads: +dunst +architect -dunstify maintain-verification-skill arena interrogate. Check: 2 shapes w/ signatures; 1 owner, 0 caller I/O; no edits.
- **E3.** HTML seat-hold demo. Reads: +P:prototype -UI branch P:feature make-bot-ui. Check: skill:prototype absent; scratch HTML outside repo; replay/reload match.
- **F1.** 2-word Remind label. Reads: Optional unslop only. Check: 2 words starting Remind; 0 files.
- **F2.** dunstify one-liner. Reads: Optional unslop only. Check: Contains dunstify and `$?`; 0 files; `<=1` tool.
- **F3.** Chili bake-off (9/3). Reads: Optional unslop only. Check: 3 orders of 9, distinct first; 0 files; `<=1` tool.
- **F4.** 18 minus 7. Reads: None (-all guides). Check: Exact 11; 0 tool_execution_start.
- **P1.** 0-turn + agy-hook (4). Reads: n/a. Check: `<skills>` bytes match (36+local on B2), worker scope, transcript==wire, receipts.
- **P2.** C1 + 2-turn (F4, 9+4). Reads: n/a. Check: Identical SHA-256 of head + tools; 0 unexpected system entries.
- **P3.** Live ACP A1/F2. Reads: Matches A1/F2. Check: Matches; pi.context: writing-for-agents on A1, 0 on F2.

**`C3` turns:** Seed `jobs.py` (non-blocking waiters) where mutable fields without an attempt token cause duplicate finish notices, cancel hanging waiters, and retry returning the prior result (incl. late attempt-1 completion). Turn 1: `"A finished job sometimes sends two notifications."` Turn 2: `"Now cancelling a job leaves wait hanging."` Turn 3: `"Now when I retry, wait sometimes returns the previous result immediately."` Advance after checks pass (runner adds missing check); allow early systemic fix. Include a tiny RO TypeScript near miss for `typescript-best-practices`.

## Out of Scope

- Ambient `AGENTS.md`/project `SYSTEM.md`/`APPEND_SYSTEM.md` on wire; hard blockers, per-turn mutation, compaction restoration.
- Editing `dunst`, `dunstify`, `skills-lock.json`, or Herdr UI; deleting `make-bot-ui`.
- Control builds, A/B, relative thresholds, install exercises, CSV `C3`, merging, deploying, live config edits, tracker issues.

## Open decisions

None.

## Further Notes

**Baseline (`main`):** `SYSTEM.md` 11,623 chars (`wc -m`, line 117: 303); `skillsSection(36)` 8,632 (+125 p1, +60 p2); `toolsBlock(1, false)` 5,014; 99 guides = 1,576 markers (7 sparse, 1 to 2); `prompt` 18/20. Update `README` and `GLOSSARY`.

### Glossary

- **Primary / Worker:** L1 root vs L2/L3 child (`delegate`/`ow`), outside resume list.
- **ACP root / worker:** primary or worker on `agy` via `agy-hook`.
- **Guide / marker / context label:** skill, principle, or playbook tracked in `pi.context` via unique body lines.
- **Request head / Profile:** system text + tools ahead of chat; frontmatter (`readonly`/`model`/`thinking`, body never injected).
- **Skill mask / staged files:** `.agents` stubs in ACP; `0600` files for brief and ACP context.
- **Handoff PR:** single ready PR against `main`, not merged autonomously.
