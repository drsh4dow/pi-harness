# Playbooks are a prompt layer that loads like principles

Skills and principles each fire on their own trigger, so nothing gave a kind of work its ordered steps. pstack, Lauren Tan's playbooks, skills and principles, does that with playbooks: one workflow per kind of work, such as a bug fix, a feature or opening a PR.

So the playbook is a third prompt layer beside the skill and the principle. The prompt lists each playbook that fits the agent's role, and the agent reads every playbook whose trigger matches before it acts. Several can apply, and the agent shapes its own workflow from them without announcing one.

## Considered options

- **A router skill with the playbooks beside it, as pstack ships it.** Rejected. In pi, a skill is in context only after the model chooses to read it, while the prompt is always in context.
- **Playbooks as ordinary skills.** Rejected. A skill is a technique that any step can use, and a playbook is the base of the session's workflow. One list for both hides which is which.
- **One playbook per task, named in the first reply.** We did this, and dropped it. The human did not want the agent "to state which playbook is using", and wants it to "shape its own session workflow using the playbooks as base, even when multiple applies".

## Consequences

- A name is unique across skills and playbooks, so that "the **name** skill" and `playbooks/<name>.md` each point at one file.

## Amendment, 2026-12-06

Every root and owner prompt carries the `<playbooks>` index, so each entry costs bytes on every request. Core recurring workflows stay in `<playbooks>`. A rare specialist workflow, such as visual parity, runtime or trace forensics, worktree cleanup, or constraint-driven development, lives as a user-invoked hidden skill (`disable-model-invocation: true`), which the user starts with `/skill:<name>`. A guide event can still deliver a hidden skill (ADR 0032). Each playbook's `when` line stays near 120 bytes.
