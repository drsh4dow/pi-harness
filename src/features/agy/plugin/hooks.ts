import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import {
	AgySession,
	type HookOutput,
	type PiCall,
	agySessionInAgy,
	claimHeld,
	heldEvents,
	piCallOf,
	transcriptTexts,
	withoutLineNumbers,
} from "#src/client/agy/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { callOf, firedBy, heldBack, reasonOf } from "#src/features/guide-gate/index.ts";
import { contextLabelOf, guideFilesIn, loadGuides, loadedFrom, publishContext } from "#src/features/loaded/index.ts";
import { editRefusal, publishRefusal, publishes } from "#src/features/orchestrator-guard/index.ts";
import { agyPromptOf, guidesFor } from "#src/features/prompt/index.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";
import { cacheHomeOf, variable } from "#src/primitives/env.ts";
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

type Role = ReturnType<typeof roleOf>;

const gated = Effect.fn("gated")(function* (event: Call<"PreToolUse">, call: PiCall, role: Role) {
	const fired = Arr.filter(firedBy(callOf({ tool: call.toolName, args: call.input })), ({ blocks }) => blocks);

	if (!Arr.isReadonlyArrayNonEmpty(fired)) {
		return Option.none<string>();
	}

	const cacheHome = yield* Effect.fromOption(cacheHomeOf(event.env));
	const conversation = { cacheHome, conversationId: event.input.conversationId };
	const blocked = yield* heldEvents(conversation);

	if (Arr.every(fired, ({ name }) => blocked.has(name))) {
		return Option.none<string>();
	}

	const files = yield* guideFilesOf({ agentDir: event.agentDir, cwd: event.input.cwd });
	const named = new Set(Arr.flatMap(fired, ({ guides }) => guides));
	const index = yield* loadGuides(files);
	const fitting = yield* guidesFor({ role, guides: Arr.filter(files, ({ name }) => named.has(name)) });
	const seen = yield* transcriptTexts(event.input.transcriptPath);
	const inContext = new Set(Arr.map(loadedFrom({ index, seen }), ({ name }) => name));
	const found = heldBack({ fired, fitting, inContext, blocked });

	if (Option.isNone(found)) {
		return Option.none<string>();
	}

	const won = yield* claimHeld({ conversation, events: Arr.map(found.value.events, ({ name }) => name) });
	const claimed = Arr.filter(fired, ({ name }) => won.includes(name));

	return Option.map(heldBack({ fired: claimed, fitting, inContext, blocked: new Set() }), reasonOf);
});

const checked = ({ agentDir, env }: Call<"PreToolUse">, call: PiCall): HookOutput["PreToolUse"] => {
	if (call.toolName !== "bash") {
		return allow;
	}

	const wrapped = wrapChecks({ bin: `${agentDir}/bin/check`, env })(call.input.command);

	return wrapped === call.input.command ? allow : { decision: "allow", overwrite: { CommandLine: wrapped } };
};

const refused = (event: Call<"PreToolUse">, call: PiCall) =>
	AgySession.match({
		Root: () =>
			editRefusal({
				call,
				cwd: event.input.cwd,
				home: event.env["HOME"],
				sessionFolder: event.input.artifactDirectoryPath ?? "",
			}),
		Owner: ({ logFile }) =>
			Effect.flatMap(Path.Path, (path) =>
				editRefusal({ call, cwd: event.input.cwd, home: event.env["HOME"], sessionFolder: path.dirname(logFile) }),
			),
		Leaf: () =>
			Effect.succeed(
				publishes(call) && event.env["PI_OWNED_WORK_PUBLISH"] !== "1"
					? Option.some(publishRefusal)
					: Option.none<string>(),
			),
	});

export const preToolUse: Handlers<HookServices>["PreToolUse"] = (event) =>
	Effect.gen(function* () {
		const session = agySessionInAgy(event.env);

		if (Option.isNone(session)) {
			return deny(notASession);
		}

		const call = yield* piCallOf(event.input.toolCall);

		if (Option.isNone(call)) {
			return allow;
		}

		const refusal = yield* refused(event, call.value)(session.value);
		const held = Option.isSome(refusal) ? refusal : yield* gated(event, call.value, roleOf(session.value));

		return Option.match(held, { onNone: () => checked(event, call.value), onSome: deny });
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
