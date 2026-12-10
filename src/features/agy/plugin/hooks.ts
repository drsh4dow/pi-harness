import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import {
	type HookOutput,
	type PiCall,
	claimHeld,
	heldEvents,
	leafSessionOf,
	piCallOf,
	transcriptTexts,
	withoutLineNumbers,
} from "#src/client/agy/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { callOf, firedBy, heldBack, reasonOf } from "#src/features/guide-gate/index.ts";
import { contextLabelOf, guideFilesIn, loadGuides, loadedFrom, publishContext } from "#src/features/loaded/index.ts";
import { publishRefusal, publishes } from "#src/features/orchestrator-guard/index.ts";
import { agyPromptOf, guidesFor } from "#src/features/prompt/index.ts";
import { skillPaths as webSkillPaths } from "#src/features/web/index.ts";
import { cacheHomeOf, variable } from "#src/primitives/env.ts";
import type { Call, Handlers } from "./dispatch.ts";

type HookServices = Effect.Services<ReturnType<typeof transcriptTexts>>;

const allow: HookOutput["PreToolUse"] = { decision: "allow" };

const deny = (reason: string): HookOutput["PreToolUse"] => ({ decision: "deny", reason });

const notALeaf =
	"agy-hook: this agy session is not a pi harness ACP leaf, since PI_OWNED_WORK_ROLE, PI_OWNED_WORK_AGY_AGENT and PI_OWNED_WORK_AGY_LOG do not name one.";

export const sessionStart: Handlers<HookServices>["SessionStart"] = ({ input, env, agentDir }) =>
	agyPromptOf({ agentDir, cwd: input.cwd, env }).pipe(
		Effect.tap(({ problems }) =>
			Effect.forEach(problems, ({ file, why }) =>
				Console.error(`agy-hook: left out of the prompt, ${file}: ${why}`),
			),
		),
		Effect.map(({ prompt }) => ({ injectSteps: [{ systemMessage: { systemMessage: prompt } }] })),
		Effect.orDie,
	);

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

const gated = Effect.fn("gated")(function* (event: Call<"PreToolUse">, call: PiCall) {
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
	const fitting = yield* guidesFor({ role: "leaf", guides: Arr.filter(files, ({ name }) => named.has(name)) });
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

export const preToolUse: Handlers<HookServices>["PreToolUse"] = (event) =>
	Effect.gen(function* () {
		if (Option.isNone(leafSessionOf(event.env))) {
			return deny(notALeaf);
		}

		const call = yield* piCallOf(event.input.toolCall);

		if (Option.isNone(call)) {
			return allow;
		}

		if (publishes(call.value) && event.env["PI_OWNED_WORK_PUBLISH"] !== "1") {
			return deny(publishRefusal);
		}

		const held = yield* gated(event, call.value);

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
