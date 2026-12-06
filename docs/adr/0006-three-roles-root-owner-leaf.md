# Three roles: root, owner and leaf, and every owner can delegate

ADRs 0036 and 0037 amend this ADR. ADR 0036 hands every edit an owner would make to a leaf, and ADR 0037 lets an owner start leaves only.

Every agent has one of three roles, after pstack's topology. The **root** is the pi at the human's terminal. An **owner** is a delegate handed one slice to build, verify, commit and report on. A **leaf** is a delegate handed one bounded task, such as a search, a review or a scoped edit.

The parent names a delegate's role on every call, with no default, because the parent knows whether it hands off a slice or a lookup. The role decides what the agent gets. Every owner can run playbooks and start delegates, and a leaf can do neither. An owner at the last level starts leaves only, so a chain stays bounded.

## Considered options

- **Role by level: level 2 owns, level 3 is a leaf.** Rejected. A level-2 reviewer and a level-2 slice owner need different tools and different rules, and the root starts both.
- **One delegate role, with per-call flags such as `canDelegate` and `playbooks`.** Rejected. The flags would hand out a tool apart from the role text that says how to use it, and a call could build combinations no role file describes.
- **No `delegate` tool for an owner at the last level.** We did this, and dropped it. In two 24-hour sessions with 507 delegates, 383 level-3 sessions could not delegate, and `architect`, `arena` and `interrogate` ran 0 times in 93 code-and-PR sessions. Last-level owners launched reviewers at least 16 times as untracked `pi -p` subprocesses, so their cost and results never reached the ledger.
- **Route a last-level owner's review through its parent.** Rejected. Every review round would pass through the parent's context, and a parent reads a child's answer only when the child ends, so the owner cannot ask mid-run.
- **A `needs: [delegate]` frontmatter key that hides delegate-only skills.** Rejected. It patches the gap between role and capability instead of removing it.
- **Forbid `pi -p` in the prompt.** Rejected. A rule held when the harness ran it and failed when an agent had to remember it, and no harness code sees a `pi -p` launch.
