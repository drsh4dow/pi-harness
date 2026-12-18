---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /skill:arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
---

# Arena

Open a checklist with one entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Start one candidate per pair in the **Arena runners** row of Subagents in `~/.pi/agent/SYSTEM.md`. Report any unavailable seat. At least two runners must produce candidates.
4. Give each candidate its own output location (a git worktree where possible, otherwise `/tmp/arena-<slug>/candidate-<n>/`), per the **separate-before-serializing-shared-state** principle.

## Phase B: Fan out

Start all N calls to `delegate` in one turn with a shared `group` and separate working directories (`cwd`), each with its `model` and `thinking`, the task, the path to the shared grounding, its own output path, and instructions to produce the artifact and a short rationale naming the alternatives it considered and what it rejected.

Count candidates only after the group returns every result. Report runners that failed to deliver. If fewer than two produced candidates, report the comparison blocked.

## Phase C: Cross-judge

Start one read-only judge. Take the first available pair in the **Arena cross-judge pool** row of Subagents in `~/.pi/agent/SYSTEM.md` outside the vendor of the agent running Arena. Pass both fields and a read-only profile (`instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"`). Tell the judge to edit nothing. If you cannot verify independence or no eligible pair is available, skip the judge and report why. While you read in Phase D, the judge scores each candidate, by path label, on each rubric criterion and recommends a base.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol.

## Phase E: Graft

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. Whoever runs Arena selects the base and decides what to carry over. If no changes are needed, adopt the base unchanged. For a discussion, synthesize the answer directly.

A worker assigned to build the result may apply the selected changes directly. If the primary ran Arena and the artifact needs changes, give one worker the base, source paths, selected changes and acceptance check. Keep one writer on the base at a time. Integrate the changes as one coherent design per **Redesign from First Principles**. Do not paste mechanically.

If the candidates converge on one shape, that is strong agreement. Note it and ship the consensus shape. No graft is needed. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, per the **prove-it-works** principle. If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
