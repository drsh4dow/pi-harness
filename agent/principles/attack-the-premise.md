---
name: principle-attack-the-premise
description: "Apply when two or more fixes based on one premise fail the same gate, or each local fix passes but a different, related failure surfaces in the same subsystem. Write down and test the premise before another fix."
disable-model-invocation: true
---

# Attack the Premise

Question the design when two or more fixes that share one premise fail the same gate. Do the same when each fix passes its checks but a different, related failure surfaces in the same subsystem.

- Write down the assumption about the system that the fixes share.
- Test it before the next fix. Find an observation that would come out differently if the premise were false, and make it. Look at how the failures are distributed, not only at how large they are.
- If the evidence contradicts the premise, find the decision that produces the failures and fix it there. If the premise holds, follow the evidence rather than forcing a redesign. Rerun the earlier checks along with the new one.
