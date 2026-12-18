import type { ExtensionAPI, Skill } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import {
	AgySession,
	acpLaunch,
	agySessionInPi,
	geminiDirOf,
	registerAcp,
	rootLogOf,
	syncPlugin,
	syncSkillMask,
} from "#src/client/agy/index.ts";
import { controlSocketOf, ownProcess } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF, loadSkills, piHost, readBriefFile } from "#src/client/pi/index.ts";
import { agySkillEnv, capturedSkills } from "#src/features/prompt/index.ts";
import { cacheHomeOf, variable } from "#src/primitives/env.ts";

interface Launcher {
	readonly agentDir: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}

interface PiSession {
	readonly file: Option.Option<string>;
	readonly id: string;
}

interface PrimarySkills {
	readonly cwd: string;
	readonly skills: ReadonlyArray<Skill>;
}

const selectedSkills = (pi: ExtensionAPI, cwd: string, agentDir: string): PrimarySkills => ({
	cwd,
	skills: loadSkills({
		cwd,
		agentDir,
		skillPaths: Arr.flatMap(pi.getCommands(), ({ source, sourceInfo }) =>
			source === "skill" ? [sourceInfo.path] : [],
		),
		includeDefaults: false,
	}).skills,
});

const agentAndLog = (session: AgySession, piSession: Option.Option<PiSession>, cacheHome: string) =>
	AgySession.match(session, {
		Root: () =>
			Effect.map(
				Effect.fromOption(piSession, () => "pi cannot start agy for a root before its session starts"),
				({ file, id }) => ({
					agent: "pi-root" as const,
					logFile: rootLogOf({ sessionFile: file, sessionId: id, cacheHome }),
				}),
			),
		Worker: ({ agent, logFile }) => Effect.succeed({ agent, logFile }),
	});

export const agyLaunch = Effect.fn("agyLaunch")(
	function* ({
		agentDir,
		env,
		session,
		piSession,
	}: Launcher & { readonly session: AgySession; readonly piSession: Option.Option<PiSession> }) {
		const path = yield* Path.Path;
		const folders = Option.all({ home: variable(env)("HOME"), cacheHome: cacheHomeOf(env) });
		const { home, cacheHome } = yield* Effect.fromOption(folders, () => "pi cannot start agy: HOME is not set");
		const { agent, logFile } = yield* agentAndLog(session, piSession, cacheHome);
		const launched = { agent, controlSocket: controlSocketOf({ env, owner: ownProcess() }) };
		const geminiDir = geminiDirOf(cacheHome);

		yield* syncPlugin({ geminiDir });

		const skillMask = yield* syncSkillMask({ home, cacheHome });

		return acpLaunch({ launched, logFile, geminiDir, skillMask, binDir: path.resolve(agentDir, "bin"), env });
	},
	Effect.catchTag("PlatformError", ({ message }) =>
		Effect.fail(`pi cannot lay out agy's plugin and skill mask: ${message}`),
	),
);

export const agy = (launcher: Launcher) => (pi: ExtensionAPI) => {
	const session = agySessionInPi(launcher.env);

	if (Option.isNone(session)) {
		return;
	}

	const host = piHost(NodeServices.layer);

	const current = {
		piSession: Option.none<PiSession>(),
		skills: Option.none<PrimarySkills>(),
	};

	pi.on("session_start", (_event, { sessionManager }) => {
		current.skills = Option.none();
		current.piSession = Option.some({
			file: Option.fromUndefinedOr(sessionManager.getSessionFile()),
			id: sessionManager.getSessionId(),
		});
	});

	const worker = AgySession.guards.Worker(session.value);

	if (!worker) {
		pi.on("before_agent_start", ({ systemPromptOptions }) => {
			current.skills = Option.some({
				cwd: systemPromptOptions.cwd,
				skills: capturedSkills(systemPromptOptions),
			});
		});
	}

	registerAcp({
		pi,
		worker,
		hook: ({ command }, cwd) =>
			host.run(
				Effect.gen(function* () {
					const spec = yield* agyLaunch({
						...launcher,
						session: session.value,
						piSession: current.piSession,
					});

					const launch = { command, ...spec };

					if (!worker) {
						const resolved = Option.getOrElse(current.skills, () => selectedSkills(pi, cwd, launcher.agentDir));
						const skills = yield* agySkillEnv(resolved.cwd, resolved.skills);

						return { ...launch, env: { ...launch.env, ...skills } };
					}

					const file = yield* Effect.fromOption(
						variable(launcher.env)(PI_OWNED_WORK_BRIEF),
						() => "No worker brief.",
					);

					const { thinking } = yield* readBriefFile(file);

					return Option.isNone(thinking) ? launch : { ...launch, requiredThinking: thinking.value };
				}),
			),
	});
};
