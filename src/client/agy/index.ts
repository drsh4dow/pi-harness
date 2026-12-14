import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_SOCK } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF } from "#src/client/pi/index.ts";
import { pathWithFirst } from "#src/primitives/env.ts";
import { LeafAgent } from "./plugin.ts";

export { agyBaseModel, agyProvider, registerAcp } from "./acp.ts";

export { claimHeld, type Conversation, heldEvents } from "./held.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "./hook.ts";

export { LeafAgent, pluginFiles, syncPlugin } from "./plugin.ts";

export { syncSkillMask } from "./skill-mask.ts";

export { transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export { type PiCall, piCallOf } from "./translate.ts";

export const PI_OWNED_WORK_AGY_AGENT = "PI_OWNED_WORK_AGY_AGENT";

export const PI_OWNED_WORK_AGY_LOG = "PI_OWNED_WORK_AGY_LOG";

type Env = Readonly<Record<string, string | undefined>>;

export const AgySession = Schema.TaggedUnion({
	Root: {},
	Owner: { logFile: Schema.NonEmptyString },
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

const decodeOwnerEnv = Schema.decodeUnknownOption(
	Schema.Struct({
		PI_OWNED_WORK_LEVEL: Schema.NonEmptyString,
		PI_OWNED_WORK_ROLE: Schema.Literal("owner"),
		[PI_OWNED_WORK_AGY_AGENT]: Schema.Literal("pi-owner"),
		[PI_OWNED_WORK_AGY_LOG]: Schema.NonEmptyString,
	}),
);

const ownerOf = (env: Env): Option.Option<AgySession> =>
	Option.map(decodeOwnerEnv(env), (owner) => AgySession.cases.Owner.make({ logFile: owner[PI_OWNED_WORK_AGY_LOG] }));

const root = AgySession.cases.Root.make({});

const hasNoLevel = (env: Env) => env["PI_OWNED_WORK_LEVEL"] === undefined;

const workerMarkers = ["PI_OWNED_WORK_SLICE", PI_OWNED_WORK_BRIEF, "PI_OWNED_WORK_PUBLISH"];

const claimsRoot = (env: Env) => {
	const role = env["PI_OWNED_WORK_ROLE"];

	return (
		hasNoLevel(env) &&
		(role === undefined || role === "root") &&
		Arr.every(workerMarkers, (key) => env[key] === undefined)
	);
};

export const agySessionInPi = (env: Env): Option.Option<AgySession> => {
	if (claimsRoot(env)) {
		return Option.some(root);
	}

	return hasNoLevel(env) ? Option.none() : Option.orElse(ownerOf(env), () => leafOf(env));
};

const hasControlSocket = (env: Env) => Str.isNonEmpty(Str.trim(env[PI_OWNED_WORK_SOCK] ?? ""));

const orchestratorInAgy = (env: Env): Option.Option<AgySession> => {
	if (!hasControlSocket(env)) {
		return Option.none();
	}

	return claimsRoot(env) && env["PI_OWNED_WORK_ROLE"] === "root" ? Option.some(root) : ownerOf(env);
};

export const agySessionInAgy = (env: Env): Option.Option<AgySession> =>
	Option.orElse(orchestratorInAgy(env), () => leafOf(env));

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

type Launched =
	| { readonly agent: "pi-root" | "pi-owner"; readonly controlSocket: string }
	| { readonly agent: LeafAgent };

const orchestratorRole = { "pi-root": "root", "pi-owner": "owner" } as const;

const roleEnvOf = (launched: Launched): Readonly<Record<string, string>> =>
	launched.agent === "pi-root" || launched.agent === "pi-owner"
		? { PI_OWNED_WORK_ROLE: orchestratorRole[launched.agent], [PI_OWNED_WORK_SOCK]: launched.controlSocket }
		: { PI_OWNED_WORK_ROLE: "leaf" };

const notPassedOn = (key: string) => Str.startsWith("ANTIGRAVITY_")(key) || key === PI_OWNED_WORK_SOCK;

export const acpLaunch = ({
	launched,
	logFile,
	geminiDir,
	skillMask,
	binDir,
	env,
}: {
	readonly launched: Launched;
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
		launched.agent,
		"--add-dir",
		skillMask,
		"--log-file",
		logFile,
	],
	env: {
		...Rec.filterMap(env, (value, key) =>
			value === undefined || notPassedOn(key) ? Result.failVoid : Result.succeed(value),
		),
		...roleEnvOf(launched),
		PATH: pathWithFirst(binDir)(env["PATH"]),
	},
});
