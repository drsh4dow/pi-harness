import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type AgyAgent, LeafAgent } from "./plugin.ts";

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

export const AgySession = Schema.TaggedUnion({
	Root: {},
	Leaf: { agent: LeafAgent, logFile: Schema.NonEmptyString },
});

export type AgySession = typeof AgySession.Type;

const decodeLeafEnv = Schema.decodeUnknownOption(
	Schema.Struct({
		PI_OWNED_WORK_ROLE: Schema.Literal("leaf"),
		[PI_OWNED_WORK_AGY_AGENT]: LeafAgent,
		[PI_OWNED_WORK_AGY_LOG]: Schema.NonEmptyString,
	}),
);

const leafOf = (env: Env): Option.Option<AgySession> =>
	Option.map(decodeLeafEnv(env), (leaf) =>
		AgySession.cases.Leaf.make({ agent: leaf[PI_OWNED_WORK_AGY_AGENT], logFile: leaf[PI_OWNED_WORK_AGY_LOG] }),
	);

const root = AgySession.cases.Root.make({});

export const agySessionInPi = (env: Env): Option.Option<AgySession> =>
	env["PI_OWNED_WORK_LEVEL"] === undefined && env["PI_OWNED_WORK_ROLE"] === undefined
		? Option.some(root)
		: leafOf(env);

export const agySessionInAgy = (env: Env): Option.Option<AgySession> =>
	env["PI_OWNED_WORK_ROLE"] === "root" ? Option.some(root) : leafOf(env);

export const geminiDirOf = (cacheHome: string): string => `${cacheHome}/pi-agent/agy/gemini`;

export const agyLogOf = ({ dir, id }: { readonly dir: string; readonly id: string }): string => `${dir}/${id}.agy.log`;

export const rootLogOf = ({
	sessionFile,
	sessionId,
	cacheHome,
}: {
	readonly sessionFile: Option.Option<string>;
	readonly sessionId: string;
	readonly cacheHome: string;
}): string => {
	const dir = Option.match(sessionFile, {
		onNone: () => `${cacheHome}/pi-agent/agy/root`,
		onSome: Str.replace(/\/[^/]*$/u, ""),
	});

	return agyLogOf({ dir, id: sessionId });
};

interface AcpLaunch {
	readonly args: Array<string>;
	readonly env: Readonly<Record<string, string>>;
}

const pathWith = (binDir: string, env: Env) => {
	const path = env["PATH"] ?? "";

	return path === "" ? binDir : `${binDir}:${path}`;
};

const roles: Readonly<Record<AgyAgent, "root" | "leaf">> = {
	"pi-root": "root",
	"pi-leaf": "leaf",
	"pi-read-only": "leaf",
};

export const acpLaunch = ({
	agent,
	logFile,
	geminiDir,
	skillMask,
	binDir,
	env,
}: {
	readonly agent: AgyAgent;
	readonly logFile: string;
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
		agent,
		"--add-dir",
		skillMask,
		"--log-file",
		logFile,
	],
	env: {
		...Rec.filterMap(env, (value, key) =>
			value === undefined || Str.startsWith("ANTIGRAVITY_")(key) ? Result.failVoid : Result.succeed(value),
		),
		PI_OWNED_WORK_ROLE: roles[agent],
		PATH: pathWith(binDir, env),
	},
});
