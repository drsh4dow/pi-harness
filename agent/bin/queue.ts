import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { exitWith } from "#src/client/child-process/index.ts";
import { queueCli } from "#src/features/checks/index.ts";

const program = Effect.flatMap(queueCli({ args: process.argv.slice(2), cwd: process.cwd() }), exitWith);

NodeRuntime.runMain(Effect.provide(program, NodeServices.layer));
