import { dispatch } from "./dispatch.ts";
import { postToolUse, preToolUse } from "./hooks.ts";
import { sessionStart } from "./session-start.ts";

export { piAgy } from "./launch.ts";

export { pluginFiles } from "./plugin.ts";

export const agyHook = dispatch({ SessionStart: sessionStart, PreToolUse: preToolUse, PostToolUse: postToolUse });
