import { dispatch, type Handlers, runHook } from "./dispatch.ts";
import { type HookServices, postToolUse, preToolUse } from "./hooks.ts";
import { sessionStart, type SessionStartServices } from "./session-start.ts";

export { piAgy } from "./launch.ts";

const handlers: Handlers<HookServices | SessionStartServices> = {
	SessionStart: sessionStart,
	PreToolUse: preToolUse,
	PostToolUse: postToolUse,
};

export const agyHook = dispatch(handlers);

export const runAgyHook = runHook(handlers);
