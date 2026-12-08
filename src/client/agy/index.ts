import * as Arr from "effect/Array";
import type * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { AgentName } from "./plugin.ts";

export { buildHook, type HookBuild, hookDrifted, hookFiles, inlinedHookBuild, rerunHook } from "./bundle.ts";

export { cacheHomeOf, claimHeld, type Conversation, heldEvents } from "./held.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "./hook.ts";

export { agentTools, type AgyError, agyReady, globalRuleTextMessage, pluginFiles, syncPlugin } from "./plugin.ts";

export { settingsNotObjectMessage } from "./settings.ts";

export { syncSkillMask } from "./skill-mask.ts";

export { transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export const agyBaseModel = "gemini-4-neon";

export const agyModel = `${agyBaseModel}-xhigh`;

export const agyRootProvider = "antigravity";

export const PI_HARNESS_AGY = "PI_HARNESS_AGY";

export const PI_AGY_HOOK_REBUILT = "PI_AGY_HOOK_REBUILT";

export const PI_OWNED_WORK_ROLE = "PI_OWNED_WORK_ROLE";

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export type Host = "pi" | "agy";

export const isHarnessSession = (env: Readonly<Record<string, string | undefined>>): boolean =>
	env[PI_HARNESS_AGY] === "1";

const decodeRole = Schema.decodeUnknownEffect(Schema.Literals(["root", "leaf"]));

export const sessionRole = (
	env: Readonly<Record<string, string | undefined>>,
): Effect.Effect<"root" | "leaf", Schema.SchemaError> => decodeRole(env[PI_OWNED_WORK_ROLE] ?? "root");

export const rootSessionEnv = ({
	binDir,
	env,
}: {
	readonly binDir: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}) => {
	const inherited = Rec.filterMap(env, (value, key) =>
		value === undefined || Str.startsWith("PI_OWNED_WORK_")(key) ? Result.failVoid : Result.succeed(value),
	);

	const path = env["PATH"] ?? "";

	return {
		...inherited,
		[PI_HARNESS_AGY]: "1",
		[PI_OWNED_WORK_ROLE]: "root",
		PATH: path === "" ? binDir : `${binDir}:${path}`,
	};
};

type Writes = "none" | "anywhere";

const deniedWrites: Readonly<Record<Writes, ReadonlyArray<string>>> = {
	none: ["write_file(*)"],
	anywhere: [],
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
	permissions: { deny: deniedWrites[writes] },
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

export { lastConversation, printOutputOf, printReplyOf } from "./stream.ts";

const printScript = `out=$1 prompt=$2
shift 2
message=$(cat -- "$prompt") || exit
"$@" -p "$message" | tee -- "$out"`;

export const printRun = ({
	model,
	settings,
	conversation,
	prompt,
	output,
}: {
	readonly model: string;
	readonly settings: SessionSettings;
	readonly conversation: Option.Option<string>;
	readonly prompt: string;
	readonly output: string;
}): ReadonlyArray<string> => {
	const resumed = Arr.flatMap(Option.toArray(conversation), (id) => ["--conversation", id]);
	const args = [...resumed, "--output-format", "stream-json"];

	return [
		"bash",
		"-o",
		"pipefail",
		"-c",
		printScript,
		"agy-print",
		output,
		prompt,
		"agy",
		"--model",
		model,
		...launchArgs({ agent: "pi-leaf", settings, args }),
	];
};
