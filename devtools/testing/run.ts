import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";

export const run = <Value, Failure>(
	effect: Effect.Effect<Value, Failure, NodeServices.NodeServices | Scope.Scope>,
): Promise<Value> => Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
