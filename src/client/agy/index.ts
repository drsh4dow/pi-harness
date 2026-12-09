import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { LeafAgent } from "./plugin.ts";

export { agyBaseModel, registerAcp } from "./acp.ts";

export { buildHook, type HookBuild, hookDrifted, hookFiles, inlinedHookBuild, rerunHook } from "./bundle.ts";

export { cacheHomeOf, claimHeld, type Conversation, heldEvents } from "./held.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "./hook.ts";

export { agyReady, agyUsageJson, globalRuleTextMessage, LeafAgent, pluginFiles, syncPlugin } from "./plugin.ts";

export { settingsNotObjectMessage } from "./settings.ts";

export { syncSkillMask } from "./skill-mask.ts";

export { decodeTranscriptRow, transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export { type PiCall, piCallOf } from "./translate.ts";

export const agyRootProvider = "antigravity";

export const PI_AGY_HOOK_REBUILT = "PI_AGY_HOOK_REBUILT";

export const PI_OWNED_WORK_ROLE = "PI_OWNED_WORK_ROLE";

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export const PI_OWNED_WORK_AGY_AGENT = "PI_OWNED_WORK_AGY_AGENT";

export const PI_OWNED_WORK_AGY_LOG = "PI_OWNED_WORK_AGY_LOG";

export const PI_OWNED_WORK_SOCK = "PI_OWNED_WORK_SOCK";

export type Host = "pi" | "agy" | "agy-in-pi";

type Env = Readonly<Record<string, string | undefined>>;

export const agyHostOf = (env: Env): Exclude<Host, "pi"> =>
	Str.isNonEmpty(env[PI_OWNED_WORK_SOCK] ?? "") ? "agy-in-pi" : "agy";

export const hostOf = (env: Env): Host => (env["ANTIGRAVITY_AGENT"] === "1" ? agyHostOf(env) : "pi");

const decodeRole = Schema.decodeUnknownEffect(Schema.Literals(["root", "leaf"]));

export const sessionRole = (env: Env): Effect.Effect<"root" | "leaf", Schema.SchemaError> =>
	decodeRole(env[PI_OWNED_WORK_ROLE] ?? "root");

export const HarnessSession = Schema.TaggedUnion({
	Root: {},
	Leaf: { agent: LeafAgent, logFile: Schema.String },
});

export type HarnessSession = typeof HarnessSession.Type;

const decodeLeaf = Schema.decodeUnknownEffect(
	Schema.Struct({ [PI_OWNED_WORK_AGY_AGENT]: LeafAgent, [PI_OWNED_WORK_AGY_LOG]: Schema.NonEmptyString }),
);

export const harnessSessionOf = Effect.fn("harnessSessionOf")(function* (env: Env) {
	const role = yield* sessionRole(env);

	if (role === "root") {
		return HarnessSession.cases.Root.make({});
	}

	const leaf = yield* decodeLeaf(env);

	return HarnessSession.cases.Leaf.make({
		agent: leaf[PI_OWNED_WORK_AGY_AGENT],
		logFile: leaf[PI_OWNED_WORK_AGY_LOG],
	});
});

export const agyLogOf = ({ dir, id }: { readonly dir: string; readonly id: string }) => `${dir}/${id}.agy.log`;

const keptOf = (env: Env, dropped: (key: string) => boolean) =>
	Rec.filterMap(env, (value, key) => (value === undefined || dropped(key) ? Result.failVoid : Result.succeed(value)));

const pathWith = (binDir: string, env: Env) => {
	const path = env["PATH"] ?? "";

	return path === "" ? binDir : `${binDir}:${path}`;
};

const rootSessionEnv = (binDir: string, env: Env, socket: Option.Option<string>) => ({
	...keptOf(env, Str.startsWith("PI_OWNED_WORK_")),
	[PI_OWNED_WORK_ROLE]: "root",
	...Option.match(socket, { onNone: () => ({}), onSome: (path) => ({ [PI_OWNED_WORK_SOCK]: path }) }),
	PATH: pathWith(binDir, env),
});

const leafSessionEnv = (binDir: string, env: Env) => ({
	...keptOf(env, (key) => key === PI_OWNED_WORK_SOCK || Str.startsWith("ANTIGRAVITY_")(key)),
	PATH: pathWith(binDir, env),
});

export const acpLaunch = ({
	session,
	skillMask,
	binDir,
	env,
	socket,
}: {
	readonly session: HarnessSession;
	readonly skillMask: string;
	readonly binDir: string;
	readonly env: Env;
	readonly socket: Option.Option<string>;
}): { readonly args: Array<string>; readonly env: Readonly<Record<string, string>> } =>
	HarnessSession.match(session, {
		Root: () => ({
			args: ["acp", "--agent", "pi-root", "--add-dir", skillMask],
			env: rootSessionEnv(binDir, env, socket),
		}),
		Leaf: ({ agent, logFile }) => ({
			args: ["acp", "--agent", agent, "--add-dir", skillMask, "--log-file", logFile],
			env: leafSessionEnv(binDir, env),
		}),
	});
