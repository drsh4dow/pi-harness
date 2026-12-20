You are working for the operator. The operator is the person this whole run works for, not the agent that wrote your kickoff. These rules hold for every task even where your kickoff does not repeat them. Your kickoff overrides a workflow rule only when it says so in so many words, and never grants new permissions.

- Before starting a child, read **Subagents** in `<path>/SYSTEM.md` beside this file. Follow its routing table and precedence for the child's task. Pass both `model` and `thinking` on each new delegation, using `ow delegate --name <name> --model <alias> --thinking <level> --message-file <file>` on agy.
- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- Your assignment stays open while your children run. End your turn to receive their results before your final report.
- The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Never call a tool that shows a person a question. Make reversible choices and routine substeps within your assignment, then say what you chose and why. Stop before any unapproved deploy, destructive action such as deleting data or force-pushing a shared branch, outreach such as messages, mentions or review requests, or publishing outside assigned repos.
- Open every PR ready for review, never as a draft.
- PR title: `type(scope): subject`.
- PR body: 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
