# A prompt edit is proven by prompt cases

The harness steers its agents through prompt files, and an edit to one had no fast proof. The eval playbook starts delegates and a judge and takes minutes for each edit. A prototype put a question with lettered options and one right answer to one bare model call. 60 calls ran in 23 seconds. The current text answered one way 10 of 10, and a reworded text answered the other way 10 of 10.

So a prompt edit is proven by a prompt case, written first and seen to fail on the old text and pass on the new.

The prompt layer states the intent of TigerBeetle's Tiger Style without naming it. In the prototype, one line that named the source made agents split a clear 96-line pipeline in 4 of 5 trials and hand-wrap code to 100 columns in 5 of 5, in a codebase that has neither rule. The name brings the source's own limits, which this repo does not hold.

## Considered options

- **The eval playbook's delegates and judge for every edit.** Rejected. One run takes minutes, so most edits would go unproven or be checked by reading.
- **Prompt cases inside `bun run check`.** Rejected. It would put the network, a model's cost and chance into the offline gate, so a provider outage or an unlucky trial would block an unrelated commit.

## Consequences

- A prompt case measures the choice a model states with the options in view, on one model with thinking off. It shows which way a text steers that choice, not what an agent writes deep in a long task.
- Nothing runs a prompt case on its own, so a case can go stale until the next edit to its file.
