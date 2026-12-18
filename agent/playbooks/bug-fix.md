---
description: "reproduce and repair wrong behavior."
---

### Bug fix

**You own this task. Plan, review, verify.** Delegate investigation and the fix to subagents, stay in the lead.

Be scientific. Every shipped line traces to runtime evidence. Belt-and-suspenders that "might help" is a hypothesis, not a fix. It does not ship. When evidence refutes a hypothesis, revert what it motivated. The smallest change the evidence justifies ships, nothing more.

1. Reproduce the failure yourself where the user sees it. Use the matching control skill for an interactive app. If it won't reproduce directly, synthesize the trigger, tighten conditions or instrument the code. Ask the user for help only after exhausting those options and explaining what you can't reach.
   For a cheap local regression check, follow the **tdd** skill. Add the check and see it fail for the reported reason before changing the implementation.
2. Apply the **fix-root-causes** principle. Form the candidate hypotheses, then rule them out until one survives. Seed them with a trace of the affected subsystem and the **why** skill for regression history. Each pass, take the split that cuts the most remaining problem space, get runtime evidence, eliminate. When program state is unclear, add instrumentation or logging and read it as the code runs. Don't guess. For a stubborn bug, record each hypothesis and what ruled it out. Confirm the surviving *mechanism* with runtime evidence before step 3's `architect` or an `interrogate` fan-out.
3. Plan the fix. If the fix crosses a function boundary, read `architect` first. A change inside one function stays local even when a regression test calls it. Delegate implementation to a subagent using the **Bug fix** pair from Subagents in `~/.pi/agent/SYSTEM.md` with a specific scope.
4. Apply the **prove-it-works** principle. Rerun the original steps and the regression checks. Verify the symptom is gone where it occurred. Report anything inconclusive. A passing unit test alone cannot prove the bug is gone.
5. When committing, follow the **sequence-verifiable-units** principle. If you added a regression check, commit the failing check first and the fix on top.
6. Run **Opening a PR**.

**Reply:** what was broken, root cause, fix, how you verified. Paste failing-then-passing repro output verbatim.
