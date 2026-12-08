import { ModelRegistry, ModelRuntime } from "@earendil-works/pi-coding-agent";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";

import { accountProviders } from "#src/features/claude-accounts/index.ts";
import type { Caller } from "#src/features/owned-work/index.ts";

export class Models extends Context.Service<Models, Caller["modelRegistry"]>()("pi-harness/features/ow-spawn/models") {}

export const modelsLayer = Layer.effect(
	Models,
	Effect.gen(function* () {
		const runtime = yield* Effect.acquireRelease(
			Effect.promise(() => ModelRuntime.create({ allowModelNetwork: false })),
			(created) => Effect.promise(() => created.settleCredentialWrites()),
		);

		const registry = new ModelRegistry(runtime);

		for (const provider of accountProviders(Function.constVoid)) {
			registry.registerProvider(provider);
		}

		return registry;
	}),
);
