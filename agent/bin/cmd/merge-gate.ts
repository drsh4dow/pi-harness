import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { exitWith } from "#src/client/child-process/index.ts";
import { ghLayer } from "#src/client/github/index.ts";
import { mergeGateCli } from "#src/features/publish/index.ts";

const program = Effect.flatMap(mergeGateCli({ args: process.argv.slice(2), env: process.env }), exitWith);

NodeRuntime.runMain(Effect.provide(program, Layer.provideMerge(ghLayer, NodeServices.layer)));
