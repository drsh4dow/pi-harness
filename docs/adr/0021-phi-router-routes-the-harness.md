# phi-router routes the harness, and the human picks the model

[phi-router](https://github.com/drsh4dow/phi-router) routes PHI as one local service for pi, Claude Code and Codex, and its pi package adds the provider `phi`. The harness uses it and keeps only what phi-router cannot see.

## Decision

- **Install.** The human runs `pi install npm:phi-router`, as phi-router's SETUP.md says. The package registers `phi/auto`, `phi/sealed` and `phi/<id>` for each Anthropic model of pi's catalog, starts the router with each session, and answers `/phi`. The harness holds no routing code.
- **Accounts.** The four accounts are phi-router's lists, in `config.json` under the XDG config folder. `src/features/phi/phi-router.config.json` is the human's file. `ultra-a` is a login folder, `ultra-b` is a key command over its setup-token, `ent` is the login folder `~/.claude` and lacks `claude-fable-5-2`, and `openai` is a BAA account by API key, because the human ruled that OpenAI chat models can handle sealed content. phi-router needs an open account for each vendor that has a BAA account, so the Codex login is the open OpenAI account. The harness's `ultra-a` and `ultra-b` providers stay for a session the human runs on them directly. phi-router reads its own logins, because the pi package forwards only pi's `anthropic` login, which is none of the four.
- **Failover.** phi-router moves a `phi` session's request to the other open account on a 429. The harness's `claude-accounts` failover stays for a session on a raw Claude account.
- **Protected session.** A session is protected when it runs on a `phi` model, and only then.
- **Delegates.** A delegate of a protected session keeps the model its alias or call names. When phi-router carries the id, the delegate runs `phi/<id>`, so the router picks the account per request. When a BAA provider carries it, the delegate runs on that provider as named, as `investigator` runs on `openai`. Otherwise it runs `phi/sealed`, and its tool result says which model was substituted. A held parent, one on a BAA provider or `phi/sealed`, never has a delegate on `phi/<id>`, since phi-router would route it by content and could send it to an open account. Its delegate runs on the first BAA provider that carries the id, and otherwise on `phi/sealed`. phi-router 0.4.0 dropped the session pin, so the harness asks phi-router nothing before a delegate starts. phi-router itself seals a delegate whose folder is in a BAA repo.
- **Children load the package.** owned-work starts each delegate with the extension file that registered `/phi`, so a delegate has the `phi` models and the same router.
- **Codemode.** A codemode script in a protected session may not call `models`, since those calls go to their own provider and bypass phi-router. The guard is the one routing rule left in the harness, in `src/features/phi/`.
- **The human picks the model.** The harness never moves a session back to a protected model. A session the human moves to a model that is not a `phi` model sends its whole conversation, sealed messages included, to that model's provider, and phi-router never sees the request. The human ruled that the choice of model, and breaking the seal with it, are theirs.

## Considered options

- **An in-process router.** We ran the policy, the judge, the verdict cache, the border, the lane log and the eval corpus under `src/features/phi-router/`, and dropped it. Two copies of the routing would drift, and only phi-router's is tested against every harness.
- **Register `phi/<id>` for the model table in the harness.** Rejected. pi keeps one registration of a provider, the package's loads last, and copying its wire couples the harness to the package's private headers.
- **Forward the harness's Claude logins through the package.** Rejected for now. The package forwards pi's `anthropic` login only, so it would need a change in phi-router.
- **Revert a switch away from a protected model, or keep guarding after it.** We did both, and dropped them. Each `/model` pick in an `ent` session was reverted with a warning, and a session switched to a raw personal model stopped with `phi border refused: tools-not-cleared`. A warning or a command that lifts the lock keeps the lock as the default.
- **Guard codemode on BAA providers too.** We did this, and dropped it. In five days it blocked 104 scripts, all in `openai/gpt-6.1-sol` sessions and none in `phi` sessions, and the sampled blocks named `models` only inside strings such as `models.py`.

## Consequences

- `divergent` from a protected parent runs on `phi/sealed`, since its model is on no Anthropic or BAA account.
- `fable` from a held parent runs on `phi/sealed`, since `ent` lacks `claude-fable-5-2`.
- A delegate started outside a BAA repo by a parent inside one is not held. phi-router judges where the delegate's lease folder is.
- Delegates and the codemode guard follow the selected model, so after a switch away from `phi` they treat the session as unprotected. When pi cannot restore a session's saved model and falls back to another, the session stays on the fallback.
- A codemode script in a session on a BAA provider may call `models`, and those calls go to their own providers, outside phi-router.
- The guard is a name match. On a `phi` model, a script can still reach `models` through `(async()=>{}).constructor("return "+"mod"+"els")()` or through `this` in sloppy mode. The human kept that limit.
- The scenarios in `src/features/phi/` run the real pi and phi-router against loopback mocks, in a network namespace, through `offline.sh`. The eval corpus and its wire scenarios live in phi-router.
