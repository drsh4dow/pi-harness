import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { exitWith } from "#src/client/child-process/index.ts";
import { owSpawn, owSpawnLayer } from "#src/features/ow-spawn/index.ts";

const hangupInterrupts = Effect.sync(() => {
	process.once("SIGHUP", () => {
		process.kill(process.pid, "SIGTERM");
	});
});

const program = Effect.gen(function* () {
	const path = yield* Path.Path;

	yield* hangupInterrupts;

	const { lines, exitCode } = yield* owSpawn({
		argv: process.argv.slice(2),
		env: process.env,
		cwd: process.cwd(),
		binDir: path.dirname(import.meta.dirname),
		pid: process.pid,
	});

	yield* Console.log(Arr.join(lines, "\n"));
	yield* exitWith(exitCode);
});

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(owSpawnLayer, NodeServices.layer)));
