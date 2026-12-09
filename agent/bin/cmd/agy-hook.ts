import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as References from "effect/References";

import { inlinedHookBuild } from "#src/client/agy/index.ts";
import { exitWith } from "#src/client/child-process/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { stateFolderLayer } from "#src/client/state-folder/index.ts";
import { runAgyHook } from "#src/features/agy/index.ts";

const program = Effect.gen(function* () {
	const path = yield* Path.Path;
	const stdin = yield* Effect.promise(() => Bun.stdin.text());

	const code = yield* runAgyHook({
		stdin,
		env: process.env,
		agentDir: path.dirname(path.dirname(import.meta.dirname)),
		build: inlinedHookBuild(),
	});

	yield* exitWith(code);
});

const childProcessLayer = Layer.provide(
	NodeChildProcessSpawner.layer,
	Layer.merge(NodeFileSystem.layer, NodePath.layer),
);

NodeRuntime.runMain(
	Effect.provide(program, [
		Layer.provideMerge(sourceStampLayer, NodeFileSystem.layer),
		Layer.provide(stateFolderLayer, NodeFileSystem.layer),
		childProcessLayer,
		NodePath.layer,
		Layer.succeed(References.LogToStderr, true),
	]),
);
