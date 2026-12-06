import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { passthrough } from "#src/client/child-process/index.ts";
import { pushRefusal } from "#src/features/push-guard/index.ts";

const [real = "git", ...args] = process.argv.slice(2);

const exitWith = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});

const program = Effect.flatMap(
	pushRefusal({ argv: args, env: process.env }),
	Option.match({
		onNone: () => Effect.flatMap(passthrough({ binary: real, args }), exitWith),
		onSome: (why) => Effect.andThen(Console.error(why), exitWith(1)),
	}),
);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
