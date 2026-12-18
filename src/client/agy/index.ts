import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_SOCK } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF } from "#src/client/pi/index.ts";
import { pathWithFirst } from "#src/primitives/env.ts";
import { offerEnv } from "./offers.ts";
import { WorkerAgent } from "./plugin.ts";

export { agyBaseModel, agyProvider, registerAcp } from "./acp.ts";

export { HookInput, HookOutput, type PostToolUseInput, type PreToolUseInput } from "./hook.ts";

export { type WorkerAgent, pluginFiles, syncPlugin } from "./plugin.ts";

export { Receipt, offerReceiptPath, offerReceiptsByLog, writeAgyOffers } from "./offers.ts";

export { syncSkillMask } from "./skill-mask.ts";

export { transcriptTexts, withoutLineNumbers } from "./transcript.ts";

export { type PiCall, piCallOf } from "./translate.ts";

export const PI_OWNED_WORK_AGY_AGENT = "PI_OWNED_WORK_AGY_AGENT";

export const PI_OWNED_WORK_AGY_LOG = "PI_OWNED_WORK_AGY_LOG";

type Env = Readonly<Record<string, string | undefined>>;

const NonBlank = Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)));

export const AgySession = Schema.TaggedUnion({
	Root: {},
	Worker: { agent: WorkerAgent, logFile: NonBlank },
});

export type AgySession = typeof AgySession.Type;

const decodeWorker = Schema.decodeUnknownOption(
	Schema.Struct({
		PI_OWNED_WORK_ROLE: Schema.Literal("worker"),
		PI_OWNED_WORK_LEVEL: Schema.Literals(["2", "3"]),
		PI_OWNED_WORK_SLICE: NonBlank,
		[PI_OWNED_WORK_BRIEF]: NonBlank,
		[PI_OWNED_WORK_AGY_AGENT]: WorkerAgent,
		[PI_OWNED_WORK_AGY_LOG]: NonBlank,
	}),
);

const workerOf = (env: Env): Option.Option<AgySession> =>
	Option.map(decodeWorker(env), (worker) =>
		AgySession.cases.Worker.make({ agent: worker[PI_OWNED_WORK_AGY_AGENT], logFile: worker[PI_OWNED_WORK_AGY_LOG] }),
	);

const root = Option.some(AgySession.cases.Root.make({}));

const rootMarkers = ["PI_OWNED_WORK_ROLE", PI_OWNED_WORK_SOCK, "PI_OWNED_WORK_DRAFT"];

const hasWorkerMarker = (env: Env) =>
	Arr.some(
		Rec.toEntries(env),
		([key, value]) => value !== undefined && Str.startsWith("PI_OWNED_WORK_")(key) && !Arr.contains(rootMarkers, key),
	);

const hasControlSocket = Schema.is(NonBlank);

const stampedRoot = (env: Env) =>
	env["PI_OWNED_WORK_ROLE"] === "root" && hasControlSocket(env[PI_OWNED_WORK_SOCK]) && !hasWorkerMarker(env);

export const agySessionInPi = (env: Env): Option.Option<AgySession> => {
	if (env[PI_OWNED_WORK_SOCK] !== undefined) {
		return stampedRoot(env) ? root : Option.none();
	}

	return env["PI_OWNED_WORK_ROLE"] === undefined && !hasWorkerMarker(env) ? root : workerOf(env);
};

export const agySessionInAgy = (env: Env): Option.Option<AgySession> => {
	if (!hasControlSocket(env[PI_OWNED_WORK_SOCK])) {
		return Option.none();
	}

	return stampedRoot(env) ? root : workerOf(env);
};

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

interface Launched {
	readonly agent: "pi-root" | WorkerAgent;
	readonly controlSocket: string;
	readonly piSessionId: string;
}

const notPassedOn = (key: string) =>
	Str.startsWith("ANTIGRAVITY_")(key) || Str.startsWith("PI_AGY_")(key) || key === PI_OWNED_WORK_SOCK;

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
		...offerEnv({ logFile, piSessionId: launched.piSessionId }),
		PI_OWNED_WORK_ROLE: launched.agent === "pi-root" ? "root" : "worker",
		[PI_OWNED_WORK_SOCK]: launched.controlSocket,
		PATH: pathWithFirst(binDir)(env["PATH"]),
	},
});
