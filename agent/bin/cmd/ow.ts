import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { exitWith } from "#src/client/child-process/index.ts";
import { ow } from "#src/features/ow-spawn/index.ts";

const program = Effect.gen(function* () {
	const { stdout, stderr, exitCode } = yield* ow({
		argv: process.argv.slice(2),
		env: process.env,
		cwd: process.cwd(),
	});

	if (Arr.isReadonlyArrayNonEmpty(stdout)) {
		yield* Console.log(Arr.join(stdout, "\n"));
	}

	if (Arr.isReadonlyArrayNonEmpty(stderr)) {
		yield* Console.error(Arr.join(stderr, "\n"));
	}

	yield* exitWith(exitCode);
});

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(briefSourcesLayer, NodeServices.layer)));
