import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";

import { agyHook } from "#src/features/agy-plugin/index.ts";

const program = Effect.promise(() => Bun.stdin.text()).pipe(
	Effect.flatMap((stdin) => agyHook({ stdin, env: process.env })),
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
