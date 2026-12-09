import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

export const spawnerAs = (rewrite: (command: ChildProcess.StandardCommand) => ChildProcess.Command) =>
	Layer.provideMerge(
		Layer.effect(
			ChildProcessSpawner.ChildProcessSpawner,
			Effect.map(ChildProcessSpawner.ChildProcessSpawner, (real) =>
				ChildProcessSpawner.make((command) =>
					Effect.suspend(() => real.spawn(ChildProcess.isStandardCommand(command) ? rewrite(command) : command)),
				),
			),
		),
		NodeServices.layer,
	);
