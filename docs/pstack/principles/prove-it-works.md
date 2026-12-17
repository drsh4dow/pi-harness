---
name: principle-prove-it-works
description: "Apply after completing a task, before declaring done. Verify against the real artifact (run the feature, read the actual value, inspect the diff), not a proxy, self-report, or 'it compiles.'"
disable-model-invocation: true
---

# Prove It Works

Verify every output by checking the real thing directly: run the feature, read the actual value, inspect the diff. Proxies (file mtimes, self-reports, cached output, "it compiles") do not count. When a check fails, suspect the observation method before the system.

As primary, run the required checks on the integrated artifact. Check that the evidence could expose a wrong result. Reusing the builder's logic to generate the expected result is not independent evidence. Running an existing check over every record is fine. Do not implement the task again to check it.

If a required claim lacks independent evidence and a focused check cannot establish it, assign a different worker to build a check from the requirements and safe source inputs. Run it yourself on the actual result, including private data only you can access. Send failures with a reproducible example for repair and recheck. Report any remaining gap. Workers may write and run checks within their assignments.

Script the check when you can. A deterministic script that reruns the comparison beats a one-time look. Keep its output where the human can see it, and commit it only when the trail must be auditable later.
