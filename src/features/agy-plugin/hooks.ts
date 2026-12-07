import * as Effect from "effect/Effect";

import type { Handlers } from "./dispatch.ts";

export const preToolUse: Handlers["PreToolUse"] = () => Effect.succeed({ decision: "allow" });

export const postToolUse: Handlers["PostToolUse"] = () => Effect.succeed({});
