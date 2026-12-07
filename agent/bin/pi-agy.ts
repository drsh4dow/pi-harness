import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

import { piAgy } from "#src/features/agy-plugin/index.ts";

const exitWith = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});

const program = Config.String("HOME").pipe(
	Effect.flatMap((home) =>
		piAgy({
			binDir: import.meta.dirname,
			cwd: process.cwd(),
			env: process.env,
			home,
			args: process.argv.slice(2),
		}),
	),
	Effect.flatMap(exitWith),
);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
