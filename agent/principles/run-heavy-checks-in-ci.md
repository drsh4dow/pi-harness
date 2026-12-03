---
when: About to run a repo's full gate or heavy verification, such as a stress run, a test repeated many times, or a mutation sweep.
---

# Run Heavy Checks in CI

Other agents share your machine, and a heavy run slows every one of them. On a 16-core machine shared by six agents, one full gate took 23 to 42 minutes locally and 3 to 5 in CI.

- While iterating, run the fast checks, such as lint and types, and the tests of the files you changed, locally.
- Run the full gate in CI on your pushed branch, with one command that needs no pull request, such as a `just ci-gate` recipe. Run it locally only to reproduce a CI failure whose log does not explain it.
- When the repo has no such command, build it as your lever: a `workflow_dispatch` trigger on the gate workflow, and a script or recipe that refuses a dirty tree or an unpushed head, runs `gh workflow run <workflow> --ref <branch>`, waits with `gh run watch <run-id> --exit-status`, and prints the SHA it ran with the failed jobs and test ids from `gh run view <run-id> --log-failed`.
- Run heavy or repeated verification on a CI runner from your pushed branch, and read the result there: a stress run, a test repeated to prove it is not flaky or load-sensitive, artificial load, a mutation sweep over the whole suite. A repeat workflow takes one test and a count, such as `just ci-repeat <test> 20`, and reports each run. One verifier's 20 busy-loop shells ran for 25 minutes and slowed every other agent's tests.
- When no workflow can run it and you cannot build one, report the check as not run, with that reason.
