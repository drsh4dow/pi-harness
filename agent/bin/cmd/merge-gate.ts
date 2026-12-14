import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { exitWith } from "#src/client/child-process/index.ts";
import { ghLayerFor } from "#src/client/github/index.ts";
import { mergeGateCli } from "#src/features/publish/index.ts";

const args = process.argv.slice(2);
const [real = "gh"] = args;
const program = Effect.flatMap(mergeGateCli({ args, env: process.env }), exitWith);
const services = Layer.provideMerge(ghLayerFor(real), NodeServices.layer);

NodeRuntime.runMain(Effect.provide(program, services));
