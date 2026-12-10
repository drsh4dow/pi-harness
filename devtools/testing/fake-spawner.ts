import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

export const spawnerAs = (rewrite: (command: ChildProcess.StandardCommand) => ChildProcess.Command) =>
	ChildProcessSpawner.ChildProcessSpawner.pipe(
		Effect.map((real) =>
			ChildProcessSpawner.make((command) =>
				Effect.suspend(() => real.spawn(ChildProcess.isStandardCommand(command) ? rewrite(command) : command)),
			),
		),
		Layer.effect(ChildProcessSpawner.ChildProcessSpawner),
		Layer.provideMerge(NodeServices.layer),
	);
