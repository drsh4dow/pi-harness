# phi-router routes the harness, and the human picks the model

PHI may reach only accounts under a BAA, and the personal Claude subscriptions cost far less than the account the BAA covers. [phi-router](https://github.com/drsh4dow/phi-router) routes each request by its content as one local service for pi, Claude Code and Codex. The harness uses it and keeps only what phi-router cannot see, because two copies of the routing would drift.

So:

- A session is protected when it runs on a `phi` model, and only then.
- A delegate stays inside its parent's boundary, and keeps the model its alias names unless no account inside that boundary carries it. A delegate of a held parent never runs where phi-router could route it to an open account. ADR 0035 says which sessions are held.
- A codemode script in a protected session may not call `models`, since those calls bypass phi-router.
- `openai` is a BAA account, because the human ruled that OpenAI chat models can handle sealed content.
- The human picks the model, and a switch away from a `phi` model breaks the seal. The human ruled that both are his choice.

## Considered options

- **An in-process router.** We ran the policy, the judge, the verdict cache and the border inside the harness, and dropped it for phi-router, which is tested against every harness.
- **Register `phi/<id>` models in the harness.** Rejected. pi keeps one registration of a provider, and copying the package's wire couples the harness to its private headers.
- **Revert a switch away from a protected model, or keep guarding after it.** We did both, and dropped them. Each `/model` pick in a protected session was reverted, and a session switched to a raw personal model stopped. A warning or a command that lifts the lock keeps the lock as the default.
- **Guard codemode on BAA providers too.** We did this, and dropped it. In five days it blocked 104 scripts, all in `openai` sessions and none in `phi` sessions, and the sampled blocks named `models` only inside strings such as `models.py`.

## Consequences

- A switch away from a `phi` model sends the whole conversation, sealed messages included, to the new model's provider.
- A codemode script in a session on a BAA provider may call `models` outside phi-router.
- A delegate started outside a BAA repo by a parent inside one is not held, since phi-router judges where the delegate runs.
- The codemode guard is a name match that a script can evade. The human kept that limit.
