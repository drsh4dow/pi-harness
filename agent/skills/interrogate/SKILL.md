---
name: interrogate
description: "Try to break a change or design and report only demonstrated failures."
disable-model-invocation: true
---

Run an adversarial [council](../council/SKILL.md). Include uncommitted changes in each isolated copy when they are in scope. Ask for a runnable reproduction, the observed result and the expected behavior. For a design, use a probe or small prototype.

Rerun each reproduction. Keep every distinct failure that breaks the intended behavior, even if only one worker found it. Report the evidence or say that none reproduced. Leave fixes to a separate request.
