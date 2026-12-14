import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import {
	AgySession,
	type HookOutput,
	type PiCall,
	agySessionInAgy,
	piCallOf,
	transcriptTexts,
	withoutLineNumbers,
} from "#src/client/agy/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { contextLabelOf, guideFilesIn, loadGuides, loadedFrom, publishContext } from "#src/features/loaded/index.ts";
import { agyPromptOf } from "#src/features/prompt/index.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";
import { variable } from "#src/primitives/env.ts";
import type { Call, Handlers } from "./dispatch.ts";

type HookServices = Effect.Services<ReturnType<typeof transcriptTexts>>;

const allow: HookOutput["PreToolUse"] = { decision: "allow" };

const deny = (reason: string): HookOutput["PreToolUse"] => ({ decision: "deny", reason });

const notASession =
	"agy-hook: this agy session is neither a pi harness agy root nor an ACP owner or leaf. A root's env has PI_OWNED_WORK_ROLE=root, a PI_OWNED_WORK_SOCK and no PI_OWNED_WORK_LEVEL. An owner's has PI_OWNED_WORK_ROLE=owner, a PI_OWNED_WORK_LEVEL, a PI_OWNED_WORK_SOCK, PI_OWNED_WORK_AGY_AGENT=pi-owner and PI_OWNED_WORK_AGY_LOG. A leaf's has PI_OWNED_WORK_ROLE=leaf, PI_OWNED_WORK_AGY_AGENT and PI_OWNED_WORK_AGY_LOG.";

const roleOf = AgySession.match({
	Root: () => "root" as const,
	Owner: () => "owner" as const,
	Leaf: () => "leaf" as const,
});

export const sessionStart: Handlers<HookServices>["SessionStart"] = ({ input, env, agentDir }) =>
	Effect.gen(function* () {
		const session = yield* Effect.fromOption(agySessionInAgy(env), () => notASession);
		const { prompt, problems } = yield* agyPromptOf({ agentDir, cwd: input.cwd, env, role: roleOf(session) });

		yield* Effect.forEach(problems, ({ file, why }) =>
			Console.error(`agy-hook: left out of the prompt, ${file}: ${why}`),
		);

		return { injectSteps: [{ systemMessage: { systemMessage: prompt } }] };
	}).pipe(Effect.orDie);

const guideFilesOf = ({ agentDir, cwd }: { readonly agentDir: string; readonly cwd: string }) =>
	Effect.map(
		Effect.all(
			[
				guideFilesIn("principle", `${agentDir}/principles`),
				guideFilesIn("playbook", `${agentDir}/playbooks`),
				guideFilesIn("skill", `${agentDir}/skills`),
				guideFilesIn("skill", `${cwd}/.pi/skills`),
				...Arr.map(webSkillPaths, (folder) => guideFilesIn("skill", folder)),
			],
			{ concurrency: "unbounded" },
		),
		Arr.flatten,
	);

const checked = ({ agentDir, env }: Call<"PreToolUse">, call: PiCall): HookOutput["PreToolUse"] => {
	if (call.toolName !== "bash") {
		return allow;
	}

	const wrapped = wrapChecks({ bin: `${agentDir}/bin/check`, env })(call.input.command);

	return wrapped === call.input.command ? allow : { decision: "allow", overwrite: { CommandLine: wrapped } };
};

export const preToolUse: Handlers<HookServices>["PreToolUse"] = (event) =>
	Effect.gen(function* () {
		const session = agySessionInAgy(event.env);

		if (Option.isNone(session)) {
			return deny(notASession);
		}

		const call = yield* piCallOf(event.input.toolCall);

		return Option.match(call, {
			onNone: () => allow,
			onSome: (piCall) => checked(event, piCall),
		});
	}).pipe(Effect.orDie);

const contextLabel = Effect.fn("contextLabel")(function* (event: Call<"PostToolUse">) {
	const files = yield* guideFilesOf({ agentDir: event.agentDir, cwd: event.input.cwd });
	const index = yield* loadGuides(files);
	const transcript = yield* transcriptTexts(event.input.transcriptPath);

	const loaded = loadedFrom({
		index,
		seen: [...transcript, { text: withoutLineNumbers(event.input.result ?? ""), by: "agent" }],
	});

	yield* publishContext(contextLabelOf({ index, loaded })).pipe(
		Effect.timeout("250 millis"),
		Effect.ignore,
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({ ...event.env })),
	);
});

export const postToolUse: Handlers<HookServices>["PostToolUse"] = (event) =>
	Effect.gen(function* () {
		if (Str.isNonEmpty(event.input.error ?? "") || Option.isNone(variable(event.env)("HC_TERMINAL_ID"))) {
			return {};
		}

		yield* contextLabel(event);

		return {};
	}).pipe(Effect.orDie);
