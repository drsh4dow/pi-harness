import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { syncSkillMask } from "#src/client/agy/index.ts";

const home = process.env["HOME"] ?? "";
const cacheHome = process.env["XDG_CACHE_HOME"] ?? "";

const mask = await Effect.runPromise(syncSkillMask({ home, cacheHome }).pipe(Effect.provide(NodeServices.layer)));

console.log(mask);
