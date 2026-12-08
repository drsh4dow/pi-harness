import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import {
	cacheHomeOf,
	claimHeld,
	heldEvents,
	type HookOutput,
	PI_OWNED_WORK_BRIEF,
	sessionRole,
	transcriptTexts,
} from "#src/client/agy/index.ts";
import { readBriefFile } from "#src/client/pi/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { callOf, firedBy, heldBack, reasonOf } from "#src/features/guide-gate/index.ts";
import { guideFilesIn, loadedFrom, loadGuides } from "#src/features/loaded/index.ts";
import { refusal } from "#src/features/orchestrator-guard/index.ts";
import { guidesFor } from "#src/features/prompt/index.ts";
import type { Handlers } from "./dispatch.ts";
import { type PiCall, piCallOf } from "./translate.ts";

type HookServices = Effect.Services<ReturnType<typeof transcriptTexts>>;

type ToolEvent = Parameters<Handlers<HookServices>["PreToolUse"]>[0];

type Env = ToolEvent["env"];

type Role = Effect.Success<ReturnType<typeof sessionRole>>;

interface Moment {
	readonly event: ToolEvent;
	readonly role: Role;
	readonly call: PiCall;
}

const allow: HookOutput["PreToolUse"] = { decision: "allow" };

const variable = (env: Env, name: string) => Option.liftPredicate(env[name] ?? "", Str.isNonEmpty);

const guideFilesOf = ({ agentDir, input }: ToolEvent) =>
	Effect.map(
		Effect.all(
			[
				guideFilesIn("principle", `${agentDir}/principles`),
				guideFilesIn("playbook", `${agentDir}/playbooks`),
				guideFilesIn("skill", `${agentDir}/skills`),
				guideFilesIn("skill", `${input.cwd}/.pi/skills`),
			],
			{ concurrency: "unbounded" },
		),
		Arr.flatten,
	);

const briefOf = (env: Env) => Effect.flatMap(Effect.fromOption(variable(env, PI_OWNED_WORK_BRIEF)), readBriefFile);

const guarded = ({ event: { input, env }, role, call }: Moment) =>
	refusal({
		session: {
			role,
			cwd: input.cwd,
			home: variable(env, "HOME"),
			sessionFolder: Option.fromUndefinedOr(input.artifactDirectoryPath),
			brief: briefOf(env),
		},
		call,
	});

const gated = Effect.fn("gated")(function* ({ event, role, call }: Moment) {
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

	const files = yield* guideFilesOf(event);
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

const checked = ({ event: { agentDir, env }, call }: Moment): HookOutput["PreToolUse"] => {
	if (call.toolName !== "bash") {
		return allow;
	}

	const wrapped = wrapChecks({ bin: `${agentDir}/bin/check`, env })(call.input.command);

	return wrapped === call.input.command ? allow : { decision: "allow", overwrite: { CommandLine: wrapped } };
};

const decided = Effect.fn("decided")(function* (moment: Moment) {
	const refused = yield* guarded(moment);
	const reason = Option.isSome(refused) ? refused : yield* gated(moment);

	return Option.match(reason, {
		onNone: () => checked(moment),
		onSome: (why): HookOutput["PreToolUse"] => ({ decision: "deny", reason: why }),
	});
});

export const preToolUse: Handlers<HookServices>["PreToolUse"] = (event) =>
	Effect.gen(function* () {
		const call = yield* piCallOf(event.input.toolCall);

		if (Option.isNone(call)) {
			return allow;
		}

		const role = yield* sessionRole(event.env);

		return yield* decided({ event, role, call: call.value });
	}).pipe(Effect.orDie);

export const postToolUse: Handlers["PostToolUse"] = () => Effect.succeed({});
