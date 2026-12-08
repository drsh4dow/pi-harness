import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { agyPrompt } from "#src/features/prompt/index.ts";

const exitWith = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});

const program = Effect.flatMap(
	agyPrompt({ binDir: import.meta.dirname, cwd: process.cwd(), env: process.env }),
	exitWith,
);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
