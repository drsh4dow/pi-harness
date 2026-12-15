# Cold probes

Write one small feature request per recurring noun. Use one or two sentences of product language. Cover every banned API across the requests without naming files, rules or examples.

For each request start a fresh worker in its own disposable worktree and branch from the run's tip. Respect the builder slot limit. Send only the request and this instruction, substituting the gates command for migrations or the check command for new repos:

> Commit on this branch. Verify with <command> and the tests you add, never the whole suite. Quote each failure you met.

Do not send role instructions, prior conversation, paths, `facts.md` or the rubric.

Judge each diff and quoted failure against all five cold-agent criteria in `$DUNST/SPECIFICATION.md` under Adoption mechanisms. For a miss, have a fresh builder fix the gate, diagnostic or exemplar. Add prose only if no gate can enforce the rule. Rerun the same request with a fresh worker.

Finish when every request's latest probe passes all five criteria on the run's tip. Remove only the disposable probe worktrees and branches.
