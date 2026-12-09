import { type Handlers, dispatch, runHook } from "./dispatch.ts";
import { type HookServices, postToolUse, preToolUse } from "./hooks.ts";
import { type SessionStartServices, sessionStart } from "./session-start.ts";

const handlers: Handlers<HookServices | SessionStartServices> = {
	SessionStart: sessionStart,
	PreToolUse: preToolUse,
	PostToolUse: postToolUse,
};

export const agyHook = dispatch(handlers);

export const runAgyHook = runHook(handlers);
