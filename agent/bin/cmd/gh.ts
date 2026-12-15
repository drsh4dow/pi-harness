import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { exitWith, passthrough } from "#src/client/child-process/index.ts";
import { ghRefusal } from "#src/features/publish/index.ts";

const [binary = "gh", ...args] = process.argv.slice(2);

const program = Option.match(ghRefusal({ argv: args, env: process.env }), {
	onNone: () => Effect.flatMap(passthrough({ binary, args }), exitWith),
	onSome: (why) => Effect.andThen(Console.error(why), exitWith(1)),
});

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
