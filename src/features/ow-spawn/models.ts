import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";

import { openModelRegistry } from "#src/client/pi/index.ts";
import { accountProviders } from "#src/features/claude-accounts/index.ts";
import type { Caller } from "#src/features/owned-work/index.ts";

export class Models extends Context.Service<
	Models,
	{ readonly load: Effect.Effect<Caller["modelRegistry"], string, Scope.Scope> }
>()("pi-harness/features/ow-spawn/models") {}

export const modelsLayer = Layer.succeed(Models, {
	load: openModelRegistry({
		create: () => ModelRuntime.create({ allowModelNetwork: false }),
		providers: () => accountProviders(Function.constVoid),
	}),
});
