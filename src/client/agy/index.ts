export {
	HookInput,
	type HookOutput,
	type PostToolUseInput,
	type PreToolUseInput,
	type SessionStartInput,
} from "./hook.ts";

export const PI_HARNESS_AGY = "PI_HARNESS_AGY";

export const isHarnessSession = (env: Readonly<Record<string, string | undefined>>): boolean =>
	env[PI_HARNESS_AGY] === "1";
