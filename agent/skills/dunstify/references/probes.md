# Probes

A **probe** is a cold agent with a narrow prompt, the contributor dunst is built for. It shows whether the repo steers such an agent with no help from you.

Write one probe prompt per noun the repo repeats. Each asks, in one or two sentences of product language, for a small feature of the repo's purpose that needs that noun. Between them the prompts need every banned API. A prompt names no file, no rule and no exemplar.

**Fan out.** One probe per prompt, up to the builder slots. Start a fresh worker on `opus` without an `instructionsFile`. Set `cwd` to its own throwaway worktree on a branch cut from the tip of the run's branch. Send only the message below.

| Send                                                                                                                                                                            | Why                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The prompt, then "Commit on this branch. Verify with <the gates command, or the check in a new repo> and the tests you add, never the whole suite. Quote each failure you met." | The prompt is all a real contributor gets, the named command keeps probes off the full check, and the failures show which messages it met |
| Nothing else                                                                                                                                                                    | A profile, `facts.md` or a path makes it warmer than the next agent will be                                                               |

**Returns.** Its branch, and the check failures it met.

**Root checks.** Judge each probe's diff on five points:

- every new file sits in a place the layout map allows, under its reserved filename;
- its feature has the parts of the exemplar and an interface test;
- it changed no shared file, such as a registry, a config or a doc;
- every gate and its own tests pass on its branch, with no suppression and no new exception;
- each failure it met ends fixed the way its message names.

A probe that misses a point shows a fault in the repo. Fix the gate, the message or the exemplar with a fresh builder, and add a line to a doc only when no gate can hold the rule. Then run that prompt again with a fresh probe. Delete each probe's branch and worktree.

**Done when** every prompt's latest probe passes all five points on the tip of the run's branch.
