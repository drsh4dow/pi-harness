---
when: Preparing a production deploy or launch, such as a pre-launch checklist or a rollback plan.
---

### Shipping and launch

**You prepare the launch and write the GO or NO-GO. The human says go.** A deploy is on the always-pause list in `~/.pi/agent/roles/root.md`, and no grant lifts it.

1. **Clear the standing bar.** Check every item in `~/.pi/agent/references/definition-of-done.md` against a run you can cite.
2. **Start the specialist reviews.** Start two delegates on the change in one turn under one `group` name, so they run in parallel. One gets `instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"` and the other gets `instructionsFile: "~/.pi/agent/instructions/security-auditor.md"`. Set each one's `model` as `playbooks/code-review-and-quality.md` says. Each task message names the change, its criteria and its checks, not the author's verdict. Skip them only when the change touches 2 files or fewer, the diff is under 50 lines, and it touches no auth, payments, data access, config or env.
3. **Walk the checklists the change reaches.** No persona covers them, so check each item yourself.
   - `~/.pi/agent/references/security-checklist.md` for every launch.
   - `~/.pi/agent/references/performance-checklist.md` when the change touches a hot path, a query or the bundle.
   - `~/.pi/agent/references/accessibility-checklist.md` when the change touches UI.
4. **Size what the deploy can break.** When it changes stored data, a schema or a wire format, run the **blast-radius** skill. A schema change ships in the expand and contract phases of `playbooks/deprecation-and-migration.md`, one deploy per phase.
5. **Write the rollback plan.** Read the baseline of the signals you will watch before the deploy, such as error rate, latency and the critical user flow, so each rollback trigger compares against a number you measured. Name the steps, such as turning off the flag that gates the new behavior, or a revert PR from a work branch. Give each migration in the deploy a down path you ran.
6. **Write the ship decision and stop.** A fault from either reviewer is a blocker unless the human accepts the risk in words. Add a `## Waiting on you` bullet for the go and end the turn.
7. **After the human's go, dogfood the live deploy.** Drive the critical flow the way a user does, then compare the signals with the baseline. When a trigger fires, report it with its evidence and the rollback step. The rollback is a deploy too, so it waits for the human's word.

```markdown
## Ship decision: GO | NO-GO

### Blockers

- [persona: finding, file:line]

### Recommended fixes

- [persona: debt or known limit, file:line]

### Accepted risks

- [risk, its mitigation, and who accepted it]

### Rollback plan

[signals and their baselines, triggers, steps]

### Specialist reports

[both reports in full, or the skip rule's three facts]
```
