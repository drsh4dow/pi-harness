# A root labels its terminal with the state folder it writes

herdr-app's Trace and Actions panels show the focused agent's `STATE.md` and `decisions.tsv` (ADR 0033). Those files live in the work's state folder, and nothing outside the agent knows which folder that is.

So the harness infers it. A state folder whose entries change during one of the session's tool calls is the one the session writes, and the root's terminal label carries it.

## Considered options

- **Parse the call for a write.** Rejected. A bash command or a codemode script also names folders it only reads, and telling `cat` from `log.sh` means parsing shell and JavaScript.
- **A tool or a pointer file the agent sets.** Rejected. It is one more instruction the agent can forget, and the folder it names can go stale.
- **The panels watch the folder.** Rejected. A state folder can hold a git worktree, and a recursive watch of that is noisy or refused.

## Consequences

- A call that writes through a path held in a shell variable names no folder and does not move the label.
- Another process writing a folder while a call that only reads it runs moves the label to that folder.
- Editing an existing file in a subfolder changes no entry of the folder itself and does not count.
