import { dispatch } from "./dispatch.ts";
import { postToolUse, preToolUse, sessionStart } from "./hooks.ts";

export const agyHook = dispatch({ SessionStart: sessionStart, PreToolUse: preToolUse, PostToolUse: postToolUse });
