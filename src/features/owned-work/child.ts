import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	cacheHomeOf,
	lastConversation,
	PI_OWNED_WORK_BRIEF,
	printOutputOf,
	printRun,
	syncSkillMask,
} from "#src/client/agy/index.ts";
import {
	type ChildPi,
	type Design,
	type PiCli,
	type PiSessions,
	type SessionAddress,
	type StagedBrief,
	stepsFileOf,
} from "#src/client/pi/index.ts";
import { type RunSpec, terminalNameOf } from "#src/client/terminals/index.ts";
import type { ReviewTarget } from "#src/features/pr/index.ts";
import { runsOnAgy } from "./models.ts";

export const levels = 3;

export const Role = Schema.Literals(["root", "owner", "leaf"]);

export type Role = typeof Role.Type;

export const ChildRole = Schema.Literals(["owner", "leaf"]);

export type ChildRole = typeof ChildRole.Type;

export const Roles = Role.pipe(Schema.NonEmptyArray);

const levelUpTo = (maximum: number) =>
	Schema.FiniteFromString.pipe(Schema.check(Schema.isBetween({ minimum: 2, maximum })));

const ChildEnv = Schema.Union([
	Schema.Struct({
		PI_OWNED_WORK_LEVEL: levelUpTo(levels),
		PI_OWNED_WORK_ROLE: Schema.Literal("owner"),
		PI_OWNED_WORK_SLICE: Schema.String,
	}),
	Schema.Struct({
		PI_OWNED_WORK_LEVEL: levelUpTo(levels + 1),
		PI_OWNED_WORK_ROLE: Schema.Literal("leaf"),
		PI_OWNED_WORK_SLICE: Schema.String,
	}),
]);

export type Self = Data.TaggedEnum<{
	Root: { readonly role: "root"; readonly level: 1 };
	Delegate: { readonly role: ChildRole; readonly level: number; readonly slice: string };
}>;

export const Self = Data.taggedEnum<Self>();

export const selfFromEnv = Effect.fn("selfFromEnv")(function* (env: Readonly<Record<string, string | undefined>>) {
	if (env["PI_OWNED_WORK_LEVEL"] === undefined) {
		return Self.Root({ role: "root", level: 1 });
	}

	const child = yield* Schema.decodeUnknownEffect(ChildEnv)(env);

	return Self.Delegate({
		role: child.PI_OWNED_WORK_ROLE,
		level: child.PI_OWNED_WORK_LEVEL,
		slice: child.PI_OWNED_WORK_SLICE,
	});
});

const startable: Record<Role, ReadonlyArray<ChildRole>> = { root: ["owner", "leaf"], owner: ["leaf"], leaf: [] };

export const childRoles = (self: Self): ReadonlyArray<ChildRole> => startable[self.role];

export const atLevel = ({ level, role }: { readonly level: number; readonly role: ChildRole }) => ({
	oomScoreAdj: String(Math.round((1000 * (level - 1)) / levels)),
	env: { PI_OWNED_WORK_LEVEL: String(level), PI_OWNED_WORK_ROLE: role },
});

export const inheritedEnv = (env: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string>> =>
	Rec.filterMap(env, (value, key) =>
		value === undefined || /^HC_TERMINAL_|^PI_OWNED_WORK_|^ANTIGRAVITY_/u.test(key)
			? Result.failVoid
			: Result.succeed(value),
	);

export const withAgentBin = (agentDir: string) => (env: Readonly<Record<string, string | undefined>>) => {
	const bin = `${agentDir}/bin`;
	const path = env["PATH"] ?? "";
	const rest = path === "" ? [] : Arr.filter(Str.split(path, ":"), (folder) => folder !== bin);

	return { ...env, PATH: Arr.join([bin, ...rest], ":") };
};

export type ChildSession = SessionAddress;

const extensionsFolder = `${import.meta.dirname}/../../../agent/extensions`;

export const childExtensions: ReadonlyArray<string> = [
	`${extensionsFolder}/owned-work/index.ts`,
	`${extensionsFolder}/checks/index.ts`,
	`${extensionsFolder}/prompt/index.ts`,
	`${extensionsFolder}/web/index.ts`,
	`${extensionsFolder}/claude-accounts/index.ts`,
	`${extensionsFolder}/compaction/index.ts`,
	`${extensionsFolder}/cache/index.ts`,
	`${extensionsFolder}/loaded/index.ts`,
	`${extensionsFolder}/guide-gate/index.ts`,
	`${extensionsFolder}/orchestrator-guard/index.ts`,
];

interface BriefCommon extends Omit<ChildPi, "session" | "brief"> {
	readonly goal: string;
	readonly state: Option.Option<string>;
	readonly facts: Option.Option<string>;
	readonly destinationFile: Option.Option<string>;
	readonly sharedDocuments: ReadonlyArray<string>;
	readonly instructions: Option.Option<{ readonly file: string; readonly text: string }>;
}

export type Brief =
	| (BriefCommon & {
			readonly role: "owner";
			readonly ownerRules: Option.Option<string>;
			readonly design: Design;
			readonly review?: never;
			readonly allowPublish?: never;
	  })
	| (BriefCommon & {
			readonly role: "leaf";
			readonly ownerRules?: never;
			readonly review?: ReviewTarget;
			readonly allowPublish?: boolean;
	  });

const stagedOf = (brief: Brief, session: ChildSession): StagedBrief => {
	const common = {
		goal: brief.goal,
		state: brief.state,
		facts: brief.facts,
		destinationFile: brief.destinationFile,
		sharedDocuments: brief.sharedDocuments,
		instructions: Option.map(brief.instructions, ({ text }) => text),
	};

	if (brief.role === "owner") {
		return {
			role: "owner",
			...common,
			ownerRules: brief.ownerRules,
			design: brief.design,
			stepsFile: stepsFileOf(session),
		};
	}

	const plain = { role: "leaf" as const, ...common };
	const leaf = brief.allowPublish === true ? { ...plain, allowPublish: true } : plain;

	if (brief.review === undefined) {
		return leaf;
	}

	const { repo, number, head } = brief.review;

	return { ...leaf, review: { pr: `${repo}#${String(number)}`, head } };
};

export interface LaunchRequest {
	readonly brief: Brief;
	readonly level: number;
	readonly childSession: ChildSession;
	readonly passEnv: Readonly<Record<string, string>>;
}

export const publishEnv = (allowPublish: boolean) => (allowPublish ? { PI_OWNED_WORK_PUBLISH: "1" } : {});

type PiCliService = (typeof PiCli)["Service"];

interface ChildRun {
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
}

const onAgy = Effect.fn("onAgy")(function* (cli: PiCliService, child: ChildPi, { brief, passEnv }: LaunchRequest) {
	const output = printOutputOf(child.session);
	const conversation = yield* lastConversation(output);
	const agent = brief.readOnly || brief.review !== undefined ? "pi-read-only" : "pi-leaf";

	const cacheHome = yield* Effect.fromOption(cacheHomeOf(passEnv), () =>
		PlatformError.badArgument({
			module: "agy",
			method: "syncSkillMask",
			description: "neither XDG_CACHE_HOME nor HOME is set",
		}),
	);

	const skillMask = yield* syncSkillMask({ home: passEnv["HOME"] ?? "~", cacheHome });
	const files = yield* cli.stage(child);

	return {
		argv: printRun({ model: child.model.id, agent, skillMask, conversation, prompt: files.message, output }),
		env: { [PI_OWNED_WORK_BRIEF]: files.brief },
	};
});

export const launch = (cli: PiCliService) => (request: LaunchRequest) => {
	const { brief, childSession } = request;
	const { oomScoreAdj, env } = atLevel({ level: request.level, role: brief.role });
	const child: ChildPi = { ...brief, session: childSession, brief: stagedOf(brief, childSession) };

	const run = runsOnAgy(brief.model)
		? onAgy(cli, child, request)
		: Effect.map(cli.launch(child), (argv): ChildRun => ({ argv, env: {} }));

	return Effect.map(run, ({ argv, env: runEnv }): Pick<RunSpec, "name" | "argv" | "env"> => ({
		name: terminalNameOf(brief.name),
		argv: ["choom", "-n", oomScoreAdj, "--", ...argv],
		env: { ...request.passEnv, ...env, ...publishEnv(brief.allowPublish === true), ...runEnv },
	}));
};

export const readReply =
	(sessions: (typeof PiSessions)["Service"]) =>
	({ session, model }: { readonly session: ChildSession; readonly model: Brief["model"] }) =>
		runsOnAgy(model) ? Effect.asSome(sessions.readAgyAnswer(session)) : sessions.readAnswer(session);
