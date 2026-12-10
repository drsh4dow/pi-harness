import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";

import { agyHook } from "#src/features/agy/index.ts";

const program = Effect.gen(function* () {
	const stdio = yield* Stdio.Stdio;
	const path = yield* Path.Path;
	const stdin = yield* stdio.stdin.pipe(Stream.decodeText, Stream.mkString);
	const answer = yield* agyHook({ stdin, env: process.env, agentDir: path.resolve(import.meta.dirname, "../..") });

	yield* Console.log(answer);
});

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
