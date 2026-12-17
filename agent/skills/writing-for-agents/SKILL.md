---
name: writing-for-agents
description: Write or review instructions that another agent can follow and check.
disable-model-invocation: true
---

For each path through the instructions, check:

- **References.** Say when to read each file and what to look up. Replace "See retry.md" with "On timeout, read retry.md for the retry limit." Keep facts every path needs beside the step that uses them.
- **Process.** Give actions in order. Name the input and the condition that selects each branch. Two agents with the same evidence should take the same steps.
- **Completion.** End each step with an observable result that covers the whole step. Replace "Check the export" with "Compare the row count and total for each Store against its orders."

For a review, quote each weak instruction and suggest a replacement. Leave the draft untouched unless asked to edit it.

For Pi skill packaging, check `~/.pi/node_modules/@earendil-works/pi-coding-agent/docs/skills.md` for frontmatter and invocation. Use the validation steps in `~/.pi/agent/pstack/playbooks/authoring-a-skill.md` to check the name, description and links.
