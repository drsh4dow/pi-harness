# PHI standing passes down the delegate lineage

The harness used to hold every session on a BAA provider. So a root the human started on `ent` or `openai`, with no `phi` model anywhere, was held too. Its `fable` and `divergent` delegates were refused on a machine that has no `phi/sealed`. The provider was also the only thing that kept a protected root's delegate on `ent` protected, and that delegate's own delegates. So the standing now comes from where the lineage started, and the environment carries it down.

So:

- A session's standing is the strictest of its lineage's standing and the standing of every model the session has run on. `phi/sealed` is held, any other `phi` model is routing, and every other model is open. `modelOf` reads the models from every `model_change` entry of the session, on any branch. A `/model` switch from `phi/auto` to `ent` keeps the session routing, and a `/tree` move back to before a `phi/sealed` pick keeps it held. A session's standing never drops while it lives.
- `launch` writes the parent's standing into the child's environment as `PHI_STANDING` on every launch, open included, after the inherited variables. The parent computes it in `modelOf` at each start and each continuation. `launch` writes the stricter of that standing and the inherited `PHI_STANDING`, so no caller can loosen what it inherited.
- A session reads `PHI_STANDING` once at session start. No variable means open. Any value other than `open`, `routing` or `held` means held.
- A root reads it too. A `pi` started from a protected delegate's shell, or a fork of its session into a tab, stays protected.
- When a held or routing placement finds no carrier and `phi/sealed` is not registered, the delegate is refused. The error names the lineage's standing and the provider the wanted model would leave the boundary for.

## Considered options

- **Keep inferring from the provider.** Rejected. A BAA provider says nothing about where the conversation came from.
- **A `standing` field in the staged brief file.** Rejected. An owner may write its own session folder and a leaf writes anywhere, so model output could rewrite the field to `open`. A root has no staged brief, so it would still need a second carrier.
- **An environment variable.** Picked. Only harness code writes it, at launch, and a delegate's own tools cannot change its process environment. `PHI_ROUTER_SESSION` already passes the root's session id down the same way.
- **The lineage as a parameter from `Tools.register` down to `modelOf`.** Rejected. `register` and `delegateTool` already take the five parameters the lint cap allows. The session's runtime provides the lineage as the Effect service `LineageStanding` instead. The service has no default, so a runtime that never provides it fails to typecheck, and at runtime the delegate call fails instead of placing as open.

## Consequences

- A root on `ent` or `openai` places every alias as an open session does, so its `divergent` delegate runs on `opencode-go`.
- A bash subprocess can set any environment and start its own `pi`, so a protected delegate can still leave its lineage that way. The same bypass exists with `--model`.
- The codemode `models` guard still keys on the session's own model. A protected lineage's delegate on `ent` or `openai` can call `models` in codemode.
