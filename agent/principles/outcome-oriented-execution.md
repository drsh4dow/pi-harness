---
when: Planning, proposing, or running a migration, upgrade, or rewrite, in code or in a document such as a roadmap or proposal, or tempted to add an interim version, stepping-stone architecture, or compatibility code to keep an intermediate state working.
---

# Outcome-Oriented Execution

Optimize for the intended, verifiable end state rather than preserving smooth intermediate states.

**Why:** Keeping every intermediate step fully stable often creates temporary compatibility code that becomes long-lived debt. Converge on the target architecture and prove correctness at explicit verification boundaries.

**Core rule:**

- Plan the move straight to the target. Never propose an interim stop on an old version, a stepping-stone architecture, or infrastructure you expect to remove later. Failure seen: a migration plan that first shipped an old framework version on the old architecture plus a self-built update server, when the operator wanted one release on the current version.
- Prioritize end-state integrity over transitional stability
- Intermediate breakage is acceptable inside a phase when it is planned, scoped, and reversible. Commit at the phase boundary, where the checks pass.

**Guardrails:**

- Use this for planned rewrites and migrations with explicit phase boundaries
- Declare where temporary breakage is acceptable
- Keep high-signal checks for actively touched areas while migrating
- Require full static and runtime verification at plan completion
