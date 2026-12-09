import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { Slices, slicesLayer, stopRoot, terminalNameOf } from "#src/client/terminals/index.ts";

const [command = ""] = process.argv.slice(2);
const slice = "pi-ow-0a1b2c3d";

const job = {
	ref: "delegate-3.x",
	name: terminalNameOf("review"),
	labels: {},
	argv: ["pi", "--name", "review"] as const,
	cwd: "/",
	env: { A: "1" },
};

const root = Effect.gen(function* () {
	const slices = yield* Slices;
	const wrapped = slices.wrap(job);

	yield* slices.stop(job.ref);
	yield* slices.stopAll;

	return wrapped;
});

const programs: Readonly<Record<string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>>> = {
	root: Effect.provide(root, Layer.provide(slicesLayer({ slice, rootPid: Option.some(4242) }), NodeServices.layer)),
	leaf: Effect.provide(root, Layer.provide(slicesLayer({ slice, rootPid: Option.none() }), NodeServices.layer)),
	stopRoot: Effect.as(stopRoot(slice), "stopped"),
};

const program = programs[command] ?? Effect.die(`unknown command ${command}`);
const exit = await Effect.runPromiseExit(program.pipe(Effect.provide(NodeServices.layer)));

console.log(JSON.stringify(exit._tag === "Success" ? exit.value : String(exit.cause)));
