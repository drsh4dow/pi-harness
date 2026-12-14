---
name: no-prose
description: "Audit unstructured agent-facing prose, replace enforceable rules with code, types, lints, and tests, and prune remaining text by blinded ablation."
disable-model-invocation: true
---

# No prose

Audit unstructured agent-facing text in scope, replace enforceable rules with executable code, types, lints, or tests, and keep only prose that proves its value under blinded ablation.

Scope defaults to the repository root, or to the directories and files the caller names.

## 1. Inventory and classify

List every unstructured agent-facing file in scope, including `AGENTS.md`, `CLAUDE.md`, `.pi/**`, `.agents/skills/**`, and architecture or spec docs. For multi-file audits, record each file's byte size and total bytes before and after edits. Classify each individual claim, not just whole files, into restates code or types, mechanically enforceable, or irreducible judgment call.

## 2. Enforce first and delete dead prose

1. Delete claims that restate code, types, package scripts, or rules an existing linter or compiler check already enforces.
2. Convert remaining mechanically enforceable claims in scope into types, typed APIs, lints whose error messages name the replacement, or tests. Verify each new check fails on a real violation, then delete the replaced prose completely. Never leave duplicate prose beside the check.
3. Never delete an operational, runtime, or security rule based on a speculative sketch for code you did not inspect or edit. Keep operational, risk, and policy guardrails until real enforcing code exists and passes verification.
4. Shrink always-on root files such as `AGENTS.md` and `CLAUDE.md` to concise survivors that checks cannot catch. Keep task-specific judgment calls in on-demand skills or path-scoped rules instead of moving them into always-on root files.

If zero prose survives Step 2, or if you are reviewing a single short file whose only survivors are concise unencodable operational or policy guardrails, stop here and reply concisely without adding an ablation section or byte-count ceremony. When the caller only asked for an audit and pruned files across multiple docs, close with a brief next-step pointer to Step 3 for the surviving prose instead of padding the reply with an unrun plan.

## 3. Run a blinded ablation eval on surviving prose

1. Pick 1 or 2 representative real tasks. Add an unrelated task if the text could trigger extra work. Freeze the tasks, models, conditions, grading checks, rubric and exclusion rules before the runs. Keep the probes and rubric out of the workspaces. Pilot the baseline to catch tasks that always pass or always fail.
2. Pre-register the prune rule before running any arm. For example, drop the larger text set unless its median beats the smaller set by at least 2 points with no probe regressions.
3. Use the same natural user request and model settings across conditions. Give each run an ordinary project name and paths. Reveal neither the comparison nor the other runs. Ask for the work, not a list of instructions followed. For each task and model, run 3 fresh isolated replicates per condition on clean commits that differ only in the text under test:
   - Condition A has the full current instructions and skills.
   - Condition B has domain-only instructions.
   - Condition C has minimal root instructions only, with zero skills and zero extra docs.
4. Audit the raw transcript of each assigned run for actual file opens and leaks. Stay within these sessions. Distinguish files the agent actually opened from files merely sitting in the system prompt, and flag any cross-condition read of git history, sibling branches, or other runs.
5. Grade only diffs and built artifacts under neutral labels. Strip condition and model names, branches, commit SHAs and agent notes. Run automated probes first. For subjective criteria, have one judge from another vendor score all conditions on the same scale. Reverse pairwise order in a second pass, count order flips as ties and check for a preference for longer answers. Read the outputs yourself and investigate disagreements.

## 4. Report, prune by the rule, and encode failures

1. Report all assigned runs, including dropouts and leaks, before any filtered results. Show medians, replicate spreads, probe pass rates and byte sizes before and after for A, B and C. Include blind pairs for subjective judgments. Call differences within the noise inconclusive.
2. List every doc and skill that was never opened, every leak or blinding defect found in transcripts or artifacts, and every case where extra text helped or hurt.
3. Apply the pre-registered prune rule to the text under test. Keep the operational guardrails from Step 2.
4. Convert every recurring failure mode seen across replicates into a test, type, or lint instead of adding new prose.
