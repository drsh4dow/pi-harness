# Probes

A **probe** is a cold agent with a narrow prompt, the contributor dunst is built for. It shows whether the repo steers such an agent with no help from you.

Write one probe prompt per noun the repo repeats. Each asks, in one or two sentences of product language, for a small feature of the repo's purpose that needs that noun. Between them the prompts need every banned API. A prompt names no file, no rule and no exemplar.

**Fan out.** One probe per prompt, up to the builder slots. Start a fresh worker with no role instructions or prior conversation in its own throwaway worktree on a branch cut from the tip of the run's branch. Send only the message below.

| Send                                                                                                                                                                            | Why                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The prompt, then "Commit on this branch. Verify with <the gates command, or the check in a new repo> and the tests you add, never the whole suite. Quote each failure you met." | The prompt is all a real contributor gets, the named command keeps probes off the full check, and the failures show which messages it met |
| Nothing else                                                                                                                                                                    | Role instructions, `facts.md` or a path make it warmer than the next agent will be                                                        |

**Returns.** Its branch, and the check failures it met.

**Root checks.** Judge each probe's diff and quoted failures against all five points of the cold-agent probe rubric in `$DUNST/SPECIFICATION.md` (Adoption mechanisms). Keep that rubric out of the probe's assignment.

A probe that misses a point shows a fault in the repo. Fix the gate, the message or the exemplar with a fresh builder, and add a line to a doc only when no gate can hold the rule. Then run that prompt again with a fresh probe. Delete each probe's branch and worktree.

**Done when** every prompt's latest probe passes all five points on the tip of the run's branch.
