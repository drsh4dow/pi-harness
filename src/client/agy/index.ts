import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { LeafAgent } from "./plugin.ts";

export { agyBaseModel, agyProvider, registerAcp } from "./acp.ts";

export { claimHeld, type Conversation, heldEvents } from "./held.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "./hook.ts";

export { LeafAgent, pluginFiles, syncPlugin } from "./plugin.ts";

export { syncSkillMask } from "./skill-mask.ts";

export { transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export { type PiCall, piCallOf } from "./translate.ts";

export const PI_OWNED_WORK_BRIEF = "PI_OWNED_WORK_BRIEF";

export const PI_OWNED_WORK_AGY_AGENT = "PI_OWNED_WORK_AGY_AGENT";

export const PI_OWNED_WORK_AGY_LOG = "PI_OWNED_WORK_AGY_LOG";

type Env = Readonly<Record<string, string | undefined>>;

export interface LeafSession {
	readonly agent: LeafAgent;
	readonly logFile: string;
}

const decodeLeafEnv = Schema.decodeUnknownOption(
	Schema.Struct({
		PI_OWNED_WORK_ROLE: Schema.Literal("leaf"),
		[PI_OWNED_WORK_AGY_AGENT]: LeafAgent,
		[PI_OWNED_WORK_AGY_LOG]: Schema.NonEmptyString,
	}),
);

export const leafSessionOf = (env: Env): Option.Option<LeafSession> =>
	Option.map(decodeLeafEnv(env), (leaf) => ({
		agent: leaf[PI_OWNED_WORK_AGY_AGENT],
		logFile: leaf[PI_OWNED_WORK_AGY_LOG],
	}));

export const AgySession = Schema.TaggedUnion({
	Root: {},
	Leaf: { agent: LeafAgent, logFile: Schema.NonEmptyString },
});

export type AgySession = typeof AgySession.Type;

const leafOf = (env: Env) => Option.map(leafSessionOf(env), (leaf) => AgySession.cases.Leaf.make(leaf));

export const agySessionInAgy = (env: Env): Option.Option<AgySession> =>
	env["PI_OWNED_WORK_ROLE"] === "root" ? Option.some(AgySession.cases.Root.make({})) : leafOf(env);

export const geminiDirOf = (cacheHome: string): string => `${cacheHome}/pi-agent/agy/gemini`;

export const agyLogOf = ({ dir, id }: { readonly dir: string; readonly id: string }): string => `${dir}/${id}.agy.log`;

interface AcpLaunch {
	readonly args: Array<string>;
	readonly env: Readonly<Record<string, string>>;
}

const pathWith = (binDir: string, env: Env) => {
	const path = env["PATH"] ?? "";

	return path === "" ? binDir : `${binDir}:${path}`;
};

export const acpLaunch = ({
	session,
	geminiDir,
	skillMask,
	binDir,
	env,
}: {
	readonly session: LeafSession;
	readonly geminiDir: string;
	readonly skillMask: string;
	readonly binDir: string;
	readonly env: Env;
}): AcpLaunch => ({
	args: [
		"acp",
		"--gemini-dir",
		geminiDir,
		"--dangerously-skip-permissions",
		"--agent",
		session.agent,
		"--add-dir",
		skillMask,
		"--log-file",
		session.logFile,
	],
	env: {
		...Rec.filterMap(env, (value, key) =>
			value === undefined || Str.startsWith("ANTIGRAVITY_")(key) ? Result.failVoid : Result.succeed(value),
		),
		PATH: pathWith(binDir, env),
	},
});
