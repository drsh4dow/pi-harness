import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Str from "effect/String";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { exitWith } from "#src/client/child-process/index.ts";
import { ow } from "#src/client/control-socket/index.ts";

const program = Effect.gen(function* () {
	const { stdout, stderr, exitCode } = yield* ow({
		argv: process.argv.slice(2),
		env: process.env,
		cwd: process.cwd(),
	});

	if (Str.isNonEmpty(stdout)) {
		yield* Console.log(stdout);
	}

	if (Str.isNonEmpty(stderr)) {
		yield* Console.error(stderr);
	}

	yield* exitWith(exitCode);
});

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(briefSourcesLayer, NodeServices.layer)));
