import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { owSpawn, owSpawnLayer } from "#src/features/ow-spawn/index.ts";

const hangupInterrupts = Effect.sync(() => {
	process.once("SIGHUP", () => {
		process.kill(process.pid, "SIGTERM");
	});
});

const report = Effect.suspend(() =>
	owSpawn({
		argv: process.argv.slice(2),
		env: process.env,
		cwd: process.cwd(),
		binDir: import.meta.dirname,
		pid: process.pid,
	}),
);

const program = Effect.gen(function* () {
	yield* hangupInterrupts;

	const { lines, exitCode } = yield* report;

	yield* Console.log(Arr.join(lines, "\n"));
	process.exitCode = exitCode;
});

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(owSpawnLayer, NodeServices.layer)));
