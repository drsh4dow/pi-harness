# Three roles: root, owner and leaf, and every owner can delegate

Every agent has one of three roles. The **root** is the pi at the human's terminal. An **owner** is a delegate handed one slice to build, verify, commit and report on; it may run a playbook and start delegates of its own. A **leaf** is a delegate handed one bounded task, such as a search, a review, a verification lane or a scoped edit; it never delegates and runs no playbook. The roles follow pstack's topology: the chat the human talks to, the agent that carries one PR, and the helper that does one piece of it.

The parent picks a delegate's role, in the `delegate` call's `role` or in the `role` of the instructions file's profile. The call wins, as it does for `model`. A call that names neither fails before anything starts, and the error says what each role is for, so the choice is never a silent default. The child reads its role from `PI_OWNED_WORK_ROLE` beside its level, and the prompt feature builds its prompt from `agent/roles/<role>.md`.

The role decides what the agent gets. Every owner has the `delegate` tool, and a leaf never has it. Level 3 is the last level an owner can hold, and an owner there starts leaves only, which run at level 4, so no chain grows past level 4. A pi that a serve or watch starts is a leaf at the last level. A playbook without `for` fits the root and owners, so a leaf's prompt lists no playbook unless one names it; a skill and a principle without `for` fit every role.

## Considered options

- **Role by level: level 2 owns, level 3 is a leaf.** Rejected. A level-2 reviewer and a level-2 slice owner need different tools and different rules, and the root starts both.
- **One delegate role, with per-call flags such as `canDelegate` and `playbooks`.** Rejected. The flags would hand out a tool apart from the role text that says how to use it, and a call could build combinations no role file describes.
- **No `delegate` tool for an owner at the last level.** We did this, and dropped it. In two 24-hour sessions of 2026-11 with 507 delegates, 383 level-3 sessions could not delegate, and `architect`, `arena` and `interrogate` ran 0 times in 93 code-and-PR sessions. Last-level owners launched reviewers at least 16 times as untracked `pi -p` subprocesses, so their cost and results never reached the ledger.
- **Route a last-level owner's review through its parent.** Rejected. Every review round would pass through the parent's context, and a parent reads a child's answer only when the child's terminal ends, so the owner has no way to ask mid-run.
- **A `needs: [delegate]` frontmatter key that hides delegate-only skills.** Rejected. It patches the gap between role and capability instead of removing it.
- **Forbid `pi -p` in the prompt.** Rejected. A rule held when the harness ran it and failed when an agent had to remember it, and no harness code sees a `pi -p` launch.

## Consequences

- A leaf's prompt carries no delegation rules and no playbooks list, so it is smaller than an owner's.
- A prompt file's `for` names `root`, `owner` or `leaf`. `arena`, `architect`, `interrogate`, `swarm`, `how` and `no-comments` name `root` and `owner`.
- Process priority spreads `choom` from 0 at the root to 1000 at a level-4 leaf: 333, 667 and 1000 at levels 2, 3 and 4.
- A level-3 owner's reviewers and arena runners are tracked delegates. Their spend reaches the cost label, and herdr-app shows them under their owner.
