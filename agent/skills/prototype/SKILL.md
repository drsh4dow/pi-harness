---
name: prototype
description: Compare layouts or walk through behavior in a throwaway prototype outside the checkout.
disable-model-invocation: true
---

Read and follow the [Prototype playbook](../../pstack/playbooks/prototype.md). Name the decision first. If there is none, hand off to [Feature](../../pstack/playbooks/feature.md) without building.

Keep all files and evidence in one fresh scratch directory outside the checkout. Use sample data in memory. No app routes, repository edits, branches, commits or issue updates.

- For behavior or state, read [LOGIC.md](LOGIC.md).
- For layout or interaction, read [UI.md](UI.md).

Return the playbook's evidence, recommendation and throwaway path with one command to try it. Hand off the chosen direction, never implement it here.
