import * as Arr from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import {
	agyHostOf,
	cacheHomeOf,
	claimHeld,
	heldEvents,
	type HookOutput,
	PI_OWNED_WORK_BRIEF,
	sessionRole,
	transcriptTexts,
	withoutLineNumbers,
} from "#src/client/agy/index.ts";
import { readBriefFile } from "#src/client/pi/index.ts";
import type { StateFolder } from "#src/client/state-folder/index.ts";
import { wrapChecks } from "#src/features/checks/index.ts";
import { callOf, firedBy, heldBack, reasonOf } from "#src/features/guide-gate/index.ts";
import { contextLabelOf, guideFilesIn, loadedFrom, loadGuides, publishContext } from "#src/features/loaded/index.ts";
import { refusal } from "#src/features/orchestrator-guard/index.ts";
import { guidesFor } from "#src/features/prompt/index.ts";
import { foldersIn, publishState, reportOn } from "#src/features/state-folder/index.ts";
import type { Handlers } from "./dispatch.ts";
import { type PiCall, piCallOf } from "./translate.ts";

export type HookServices = Effect.Services<ReturnType<typeof transcriptTexts>> | StateFolder;

type ToolEvent = Parameters<Handlers<HookServices>["PreToolUse" | "PostToolUse"]>[0];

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
			host: agyHostOf(env),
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

const labelled = <Failure, Services>(env: Env, write: Effect.Effect<void, Failure, Services>) =>
	write.pipe(
		Effect.timeout("250 millis"),
		Effect.ignore,
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({ ...env })),
	);

const stateReport = Effect.fn("stateReport")(function* ({ event, role, call }: Moment) {
	const home = variable(event.env, "HOME");

	if (role !== "root" || (call.toolName !== "write" && call.toolName !== "edit") || Option.isNone(home)) {
		return Option.none<string>();
	}

	const folder = Arr.head(foldersIn({ home: home.value, input: call.input.path }));

	if (Option.isNone(folder)) {
		return Option.none<string>();
	}

	yield* labelled(event.env, publishState(folder.value));

	return call.input.path === `${folder.value}/STATE.md`
		? yield* reportOn({ folder: folder.value, name: "STATE.md" })
		: Option.none<string>();
});

const contextLabel = Effect.fn("contextLabel")(function* ({ event }: Moment, result: string) {
	if (Option.isNone(variable(event.env, "HC_TERMINAL_ID"))) {
		return;
	}

	const files = yield* guideFilesOf(event);
	const index = yield* loadGuides(files);
	const transcript = yield* transcriptTexts(event.input.transcriptPath);
	const loaded = loadedFrom({ index, seen: [...transcript, { text: withoutLineNumbers(result), by: "agent" }] });

	yield* labelled(event.env, publishContext(contextLabelOf({ index, loaded })));
});

export const postToolUse: Handlers<HookServices>["PostToolUse"] = (event) =>
	Effect.gen(function* () {
		if (Str.isNonEmpty(event.input.error ?? "")) {
			return {};
		}

		const call = yield* piCallOf(event.input.toolCall);

		if (Option.isNone(call)) {
			return {};
		}

		const moment = { event, role: yield* sessionRole(event.env), call: call.value };
		const result = event.input.result ?? "";

		const [report] = yield* Effect.all([stateReport(moment), contextLabel(moment, result)], {
			concurrency: "unbounded",
		});

		return Option.match(report, {
			onNone: () => ({}),
			onSome: (problems) => ({ overwriteResult: `${result}\n\n${problems}` }),
		});
	}).pipe(Effect.orDie);
