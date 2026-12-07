import { dispatch, runHook } from "./dispatch.ts";
import { postToolUse, preToolUse } from "./hooks.ts";
import { sessionStart } from "./session-start.ts";

export { piAgy } from "./launch.ts";

export { pluginFiles } from "./plugin.ts";

const handlers = { SessionStart: sessionStart, PreToolUse: preToolUse, PostToolUse: postToolUse };

export const agyHook = dispatch(handlers);

export const runAgyHook = runHook(handlers);
