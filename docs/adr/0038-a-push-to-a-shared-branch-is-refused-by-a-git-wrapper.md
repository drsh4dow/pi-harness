# A push to a shared branch is refused by a `git` wrapper

An agent's work reaches a shared branch only through a PR, and the merge gate of ADR 0009 checks that PR. A plain `git push origin HEAD:main` skips both. So a `git` wrapper first on the agent's PATH, beside the `gh` wrapper, refuses a push whose destination is `main`, `master`, `staging`, `prod` or `production`. It reads every refspec form, a deletion, `--all`, `--mirror`, a matching push, an alias for push, and a bare push from a shared branch or from a branch whose upstream is one. Agents have no override, for the reason ADR 0009 gives.

A push to a remote whose URL is a local path always passes. Scratch repositories in tests and scenarios push to `main` of a local bare repository, and nobody else uses that branch.

Any command other than a push stays a plain `exec` of the real `git` from the shell script, since git runs a builtin before it looks for an alias. Only a push or a command that is not a builtin starts `bun`.

## Considered options

- **Branch protection on GitHub.** Stronger, since it also stops a push from any other client. Not now. It needs admin rights on every repository the agent pushes to, as ADR 0009 found for verdicts.
- **A pre-push hook.** Rejected. `--no-verify` skips it, and a repository's own `core.hooksPath` replaces it.
- **An override for agents.** Rejected, as in ADR 0009.

## Consequences

- The wrapper stops ordinary pushes, not a deliberate bypass. The real `git` by its full path, `git send-pack`, and a shell alias such as `!git push` go around it.
- An alias is split on whitespace, so an alias with quoted words may read differently than git reads it.
