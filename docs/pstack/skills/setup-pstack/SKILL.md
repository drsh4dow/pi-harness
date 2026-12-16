---
name: setup-pstack
description: Configure which models pstack uses per role and at what reasoning budget. Detects your available models and writes an optional file that overrides the skill defaults. Use for /skill:setup-pstack, "configure pstack models", "pstack budget", or changing pstack's model choices.
---

# Setup pstack

Write `~/.pi/agent/pstack-models.md`, an optional user-owned file that sets pstack's model per role. No file is needed for the defaults. `/skill:poteto-mode`, `/skill:arena`, `/skill:swarm`, and `/skill:interrogate` explicitly read it when used. Pi doesn't inject it automatically. Don't change Pi settings or `SYSTEM.md`.

## Steps

### 1. Detect available models

Enumerate the model aliases you can pass to `delegate` in this session. Check `pi --list-models` for the user's available models. If you cannot detect any, ask the user to paste the models they have access to. Never write a model you have not confirmed is available. Pass the alias as an explicit `model` to `delegate` and the reasoning level separately as `thinking`.

### 2. Load current state

The default role-to-model mapping is the file shape shown in step 5 below. If `~/.pi/agent/pstack-models.md` already exists, read it and treat its `# budget` line and its role values as the current choices. Otherwise start from those defaults. A line whose role is not in step 5, such as `hardest tasks`, `architect runners`, `reflect tooling`, or `why investigators`, is from a retired role. Drop it.

A file without the `# defaults: 3` line comes from an older setup. Before step 3, a `# budget: unlimited` line becomes `large`, because no role runs above `xhigh`.

Every other value is the user's choice and stays. Tell the user which values you replaced.

### 3. Budget, map, and confirm

**(a) Ask for a budget.** Offer these three options with these exact labels, and name the current budget when the file records one. With no file, say that `large` matches the skill defaults.

- `large — xhigh reasoning`
- `medium — high reasoning`
- `small — medium reasoning`

**(b) Apply it.** Build the working table from the skill defaults, and on a re-run keep any role you changed by model or list. Each role has a target effort, which is its default's effort moved by the budget. `large` keeps it, `medium` lowers it one step, and `small` lowers it two steps, on the ladder `xhigh` > `high` > `medium` > `low`. No role runs above `xhigh`, and a target at the bottom of the ladder stays there. Most defaults are at `xhigh`, and each budget label names where those land. Set `thinking` for every model in the role, panel entries included, to the target for its seat. If that level is unavailable, use the same model's highest available level at or below the target, else mark the role as needing a choice. So `medium` turns `astra xhigh` into `astra high` and `astra high` into `astra medium`, and `small` turns them into `astra medium` and `astra low`.

**(c) Show the roles and confirm.** Show every role with its model and thinking level, marking any model not in the detected set as needing a choice. Also list each line step 2 dropped. Ask whether to accept as-is or change specific roles, offering the detected models at `xhigh` or below as the options. For panel roles (arena runners, interrogate reviewers) the value is a list, and one subagent runs per entry, so the list length sets the count. `arena cross-judge pool` is also a list, but Arena runs one judge. It tries only values from a vendor other than the parent's, in list order, so order it by preference. `swarm workers` is the default model for every worker unless a race or comparison assigns another model per arm.

### 4. Validate

Every model written must be in the detected set and its `thinking` at `xhigh` or below. If a chosen model is not available, stop and ask again.

### 5. Write the file

Write `~/.pi/agent/pstack-models.md` with the `# defaults: 3` line, a `# budget` line with the chosen label and the effort that label names, and one line per role, using the same labels poteto-mode uses. Overwrite the whole file so re-runs stay idempotent. Shape:

```
# pstack model configuration. One line per role. Delete a line to fall back to the skill default.
# Each entry is a model alias followed by its thinking level. Pass them separately to delegate.
# defaults: 3
# budget: large (xhigh)
feature, refactoring: astra xhigh
bug-fix: astra xhigh
perf-issue: astra xhigh
hillclimb: astra xhigh
judgment and prose: opus xhigh
mechanical work: neon high
arena runners: astra high, opus high, neon xhigh
arena cross-judge pool: opus high, astra high, neon xhigh
swarm workers: astra high
interrogate reviewers: astra high, opus high, neon xhigh
```

### 6. Confirm

Tell the user the file was written and that it applies the next time a skill reads it. Re-running this skill updates it.

### 7. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a `verify-*` skill, or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /skill:create-verification-skill." On yes, read `~/.pi/agent/skills/create-verification-skill/SKILL.md` and follow it. On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (a project skill that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /skill:create-formal-verification-skill." On yes, read `~/.pi/agent/skills/create-formal-verification-skill/SKILL.md` and follow it. On no, move on without pushing.
