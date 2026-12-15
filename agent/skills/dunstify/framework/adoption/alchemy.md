# Effect applications

For new TypeScript applications using Effect, propose `alchemy`, `@alchemy.run/domain` and `@alchemy.run/ai`. Use [Effect UI Kit and Tailwind v4](ui.md#effect-ui) for an open web UI. Respect explicit choices and existing stacks. Don't add a cloud, model subscription or AI feature just to exercise the stack.

## Run the reference

Copy [examples/alchemy](../examples/alchemy/) to scratch. From the copy with Bun 1.4.5 and Node 26:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
```

The [button](../examples/alchemy/packages/web/Reserve.ts) and [scripted buyer](../examples/alchemy/packages/server/Buyer.process.ts) compete for the same item. The [interaction test](../examples/alchemy/test/Reserve.test.ts) clicks the real view over an in-process client. [Server tests](../examples/alchemy/packages/server/Shop.test.ts) race both callers and retry a command. Domain Story checks events and refusals; Verify must prove both stock rules. No browser server, model, credentials or deployment required.

This is a stack probe, not a replacement kit. It pins Alchemy 2.0.0-beta.88, Effect 4.2.1 and TypeScript 7.0.2. Review the [declaration patches](../examples/alchemy/patches/) before adopting: Domain optional success, Cloudflare Worker globals and optional publish, capnp-es array types. On upgrade try without them first. Never silence dependency errors. The graph uses SWC despite the TypeScript 7.0 compiler API warning; [negative tests](../examples/alchemy/test/Boundaries.test.ts) require a type-only leak to fail.

## Map the application

Use [Alchemy's layout](https://alchemy.run/domain/project-layout/) and map these roles onto the [kit boundaries](typescript.md#boundaries). One manifest suffices for the example. Give independently built targets their own workspace packages.

- **`packages/domain`** is the shared, browser-safe model. Group by aggregate. Put commands, events and refusals in `*.command.ts`; decide against one key and evolve from events. The hosted aggregate is the only writer per key. Declare ports and middleware here, not implementations. In [`*.api.ts`](../examples/alchemy/packages/domain/Shop.api.ts), list **commands, views, queries and streams**. An omitted list exposes the entire category; `[]` exposes none. Authorize each operation independently.
- **`packages/server`** owns the model's persistence and external clients. Resolve identity from verified credentials, never command input. Use separate [AI processes](https://alchemy.run/ai/project-layout/) (`*.process.ts`), tools (`*.tool.ts`) and model layers. Give sessions only the commands and tools they need. Derive IDs from trusted calls; reuse one on retry. A command ID isn't proof of identity or scoped to an actor.
- **`packages/web`** imports only the domain API and value schemas. Use `make(ShopApi)` from `@alchemy.run/domain/EffectUI`. Provide the API client at mount. Keep credentials out of messages, models and bundles.
- **[`alchemy.run.ts`](../examples/alchemy/alchemy.run.ts)** composes providers, state, runtime entries and outputs. Never import it from a runtime. [Construction](https://alchemy.run/infrastructure-as-effects/phases/) runs during planning and cold start: bind resources there. Read requests and run commands, session calls and business I/O inside handlers. Never supply `RuntimeContext.phantom` outside tests.

## Choose the host separately

The [Cloudflare reference](../examples/alchemy/packages/server/ShopWorker.ts) type-checks a private Worker with Durable Objects and a single operator token. It doesn't serve the demo page or run a model. Never ship `SHOP_TOKEN` to a browser. For a live app provide the project's user authentication and host agent layers with `AICloudflare.ProcessSessions`. For AWS web hosting see [Website.EffectUI](https://alchemy.run/aws/frontend/effect-ui/). Treat even `alchemy dev` as potentially provisioning resources; get approval first.
