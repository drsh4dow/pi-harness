import type * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export { buildHook, type HookBuild, hookDrifted, hookFiles, inlinedHookBuild, rerunHook } from "./bundle.ts";

export { cacheHomeOf, claimHeld, type Conversation, heldEvents } from "./held.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput, type SessionStartInput } from "./hook.ts";

export {
	type AgyError,
	installPlugin,
	oversizedRuleFiles,
	type PluginFile,
	ruleFileByteLimit,
	stagePlugin,
} from "./plugin.ts";

export { transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export const PI_HARNESS_AGY = "PI_HARNESS_AGY";

export const PI_AGY_HOOK_REBUILT = "PI_AGY_HOOK_REBUILT";

export const PI_OWNED_WORK_ROLE = "PI_OWNED_WORK_ROLE";

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export const isHarnessSession = (env: Readonly<Record<string, string | undefined>>): boolean =>
	env[PI_HARNESS_AGY] === "1";

const decodeRole = Schema.decodeUnknownEffect(Schema.Literals(["root", "leaf"]));

export const sessionRole = (
	env: Readonly<Record<string, string | undefined>>,
): Effect.Effect<"root" | "leaf", Schema.SchemaError> => decodeRole(env[PI_OWNED_WORK_ROLE] ?? "root");

export type AgentName = "pi-root" | "pi-leaf";

export const agentTools = [
	"read_file",
	"write_file",
	"edit_file",
	"run_command",
	"manage_task",
	"update_steps",
	"ask_question",
	"search_web",
	"schedule",
] as const;

export const nativeSubagentTools = [
	"invoke_subagent",
	"define_subagent",
	"manage_subagents",
	"send_message",
	"swarm",
	"run_workflow",
] as const;

type Writes = "outside-workspace" | "none";

const deniedPaths: Readonly<Record<Writes, (workspace: string) => string>> = {
	"outside-workspace": (workspace) => workspace,
	none: () => "*",
};

const SessionSettings = Schema.Struct({
	enableTerminalSandbox: Schema.Literal(false),
	trustedWorkspaces: Schema.Array(Schema.String),
	permissions: Schema.Struct({ deny: Schema.Array(Schema.String) }),
});

type SessionSettings = typeof SessionSettings.Type;

const settingsJson = Schema.encodeOption(Schema.fromJsonString(SessionSettings));

export const sessionSettings = ({
	workspace,
	writes,
}: {
	readonly workspace: string;
	readonly writes: Writes;
}): SessionSettings => ({
	enableTerminalSandbox: false,
	trustedWorkspaces: [workspace],
	permissions: { deny: [`write_file(${deniedPaths[writes](workspace)})`] },
});

export const launchArgs = ({
	agent,
	settings,
	args,
}: {
	readonly agent: AgentName;
	readonly settings: SessionSettings;
	readonly args: ReadonlyArray<string>;
}): ReadonlyArray<string> => [
	"--agent",
	agent,
	"--dangerously-skip-permissions",
	"--settings",
	Option.getOrThrow(settingsJson(settings)),
	...args,
];
