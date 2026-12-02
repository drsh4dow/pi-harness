---
when: About to end a session, or starting a fresh one to continue earlier work.
for: [root]
---

# Persist at Session Boundaries

A fresh session is safe at a completed task boundary, not at an arbitrary token count.

- Before leaving the current session, persist in the state folder, `~/.local/state/pi-agent/<project>/<work>/`. It is the only place a handoff note lives. `STATE.md` holds the destination and the human's standing instructions in their words, what waits on the human, the decisions in force, the playbook steps done, skipped and open, and under `## Status` the current task and the next one, the files changed and the working-tree state, the exact verification commands and outcomes, and unresolved questions and risks. `decisions.tsv` holds the decision trail.
- In the fresh session, read the rules, `STATE.md`, and actual `git status` before acting.
