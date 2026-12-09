import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { exitWith } from "#src/client/child-process/index.ts";
import { agyPrompt } from "#src/features/prompt/index.ts";

const program = Effect.flatMap(
	Effect.flatMap(Path.Path, (path) =>
		agyPrompt({ binDir: path.dirname(import.meta.dirname), cwd: process.cwd(), env: process.env }),
	),
	exitWith,
);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
