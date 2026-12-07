import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { agyHook } from "#src/features/agy-plugin/index.ts";

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const stdin = yield* Effect.promise(() => Bun.stdin.text());

	return yield* agyHook({ stdin, env: process.env, agentDir: path.dirname(import.meta.dirname) });
}).pipe(
	Effect.flatMap(Console.log),
	Effect.catchTag("SchemaError", ({ message }) =>
		Effect.andThen(
			Console.error(`agy-hook: ${message}`),
			Effect.sync(() => {
				process.exitCode = 1;
			}),
		),
	),
);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
