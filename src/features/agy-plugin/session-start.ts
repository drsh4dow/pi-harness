import * as Effect from "effect/Effect";

import type { Handlers } from "./dispatch.ts";

export const sessionStart: Handlers["SessionStart"] = () => Effect.succeed({});
