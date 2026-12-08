import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";

import { accountProviders } from "#src/features/claude-accounts/index.ts";
import type { Caller } from "#src/features/owned-work/index.ts";

export class Models extends Context.Service<
	Models,
	{ readonly load: Effect.Effect<Caller["modelRegistry"], string, Scope.Scope> }
>()("pi-harness/features/ow-spawn/models") {}

export const registryOf = (create: () => Promise<ModelRuntime>) =>
	Effect.acquireRelease(
		Effect.tryPromise({ try: create, catch: (cause) => `pi's model registry did not load: ${String(cause)}` }),
		(created) => Effect.promise(() => created.settleCredentialWrites()),
	).pipe(
		Effect.map((runtime) => {
			const registry = new ModelRegistry(runtime);

			for (const provider of accountProviders(Function.constVoid)) {
				registry.registerProvider(provider);
			}

			return registry;
		}),
	);

export const modelsLayer = Layer.succeed(Models, {
	load: registryOf(() => ModelRuntime.create({ allowModelNetwork: false })),
});
