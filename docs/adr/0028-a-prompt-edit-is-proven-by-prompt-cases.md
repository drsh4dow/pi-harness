---
status: accepted
---

# A prompt edit is proven by prompt cases

Amended in part by ADR 0032.

The harness steers its agents through prompt files, and an edit to one had no fast proof. The eval playbook starts delegates and a judge and takes minutes for each edit. A throwaway prototype put a question with lettered options and one right answer to one bare model call, and read the first letter of the reply. 60 calls ran in 23 seconds. The current text answered one way 10 of 10, and a reworded text answered the other way 10 of 10.

So a prompt edit is proven by prompt cases. Before a prompt file changes, its prompt case is written and seen to fail. `bun run cases --base main <prompt-file>` then shows the case failing on the text at `main` and passing on the working tree, with its controls unchanged, and the commit body carries that output. `CODING_STANDARDS.md` holds the rule, since the runner exists only in this repo.

The discipline the prompt layer carries comes from TigerBeetle's Tiger Style, and the prompt layer states its intent without naming the source. Each rule is worded in the file that owns it. In the prototype, one line that named the source made agents split a clear 96-line pipeline in 4 of 5 trials and hand-wrap code to 100 columns in 5 of 5, in a codebase that has neither rule. The name brings the source's own limits on function length and line width, which this repo does not hold.

## Considered options

- **The eval playbook's delegates and judge for every edit.** Rejected. One run takes minutes, so most edits would go unproven or be checked by reading.
- **Prompt cases inside `bun run check`.** Rejected. It would put the network, a model's cost and chance into the offline gate, so a provider outage or an unlucky trial would block an unrelated commit.

## Consequences

- A prompt case measures the choice a model states with the options in view, on one model with thinking off. It shows which way a text steers that choice, not what an agent writes deep in a long task.
- A prompt case runs on demand and once before a prompt change is pushed. Nothing runs it on its own, so a case can go stale until the next edit to its file.
