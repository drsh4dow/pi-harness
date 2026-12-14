import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { PI_OWNED_WORK_AGY_AGENT, PI_OWNED_WORK_AGY_LOG, agyLogOf } from "#src/client/agy/index.ts";
import { type ChildPi, PI_OWNED_WORK_BRIEF, type PiCli, stagedBriefPath } from "#src/client/pi/index.ts";
import { type RunSpec, terminalNameOf } from "#src/client/terminals/index.ts";
import { publishAllowed } from "#src/features/publish/index.ts";
import { pathWithFirst, withoutTrailingSlash } from "#src/primitives/env.ts";
import { runsOnAgy } from "./models.ts";
import type { Brief, ChildSession } from "./work.ts";

export const levels = 3;

const ChildEnv = Schema.Struct({
	PI_OWNED_WORK_LEVEL: Schema.Literals(["2", "3"]),
	PI_OWNED_WORK_ROLE: Schema.Literal("worker"),
	PI_OWNED_WORK_SLICE: Schema.NonEmptyString,
	[PI_OWNED_WORK_BRIEF]: Schema.NonEmptyString,
});

export type Self = Data.TaggedEnum<{
	Root: { readonly role: "root"; readonly level: 1 };
	Delegate: { readonly role: "worker"; readonly level: 2 | 3; readonly slice: string };
}>;

export type Role = Self["role"];

export const Self = Data.taggedEnum<Self>();

export const selfFromEnv = Effect.fn("selfFromEnv")(function* (env: Readonly<Record<string, string | undefined>>) {
	if (publishAllowed(env)) {
		return Self.Root({ role: "root", level: 1 });
	}

	const child = yield* Schema.decodeUnknownEffect(ChildEnv)(env);

	return Self.Delegate({
		role: child.PI_OWNED_WORK_ROLE,
		level: child.PI_OWNED_WORK_LEVEL === "2" ? 2 : 3,
		slice: child.PI_OWNED_WORK_SLICE,
	});
});

export const canDelegate = ({ level, readOnly }: { readonly level: Self["level"]; readonly readOnly: boolean }) =>
	level < levels && !readOnly;

export const atLevel = (level: 2 | 3) => ({
	oomScoreAdj: String(Math.round((1000 * (level - 1)) / levels)),
	env: { PI_OWNED_WORK_LEVEL: String(level), PI_OWNED_WORK_ROLE: "worker" },
});

export const inheritedEnv = (env: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string>> =>
	Rec.filterMap(env, (value, key) =>
		value === undefined || /^HC_TERMINAL_|^PI_OWNED_WORK_/u.test(key) ? Result.failVoid : Result.succeed(value),
	);

export const agentBinPath = (agentDir: string) => (path: string | undefined) =>
	pathWithFirst(`${withoutTrailingSlash(agentDir)}/bin`)(path);

export const withAgentBin = (agentDir: string) => (env: Readonly<Record<string, string | undefined>>) => ({
	...env,
	PATH: agentBinPath(agentDir)(env["PATH"]),
});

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
	`${extensionsFolder}/usage-ledger/index.ts`,
	`${extensionsFolder}/google-ai-ultra/index.ts`,
	`${extensionsFolder}/agy/index.ts`,
];

export interface LaunchRequest {
	readonly brief: Brief;
	readonly level: 2 | 3;
	readonly childSession: ChildSession;
	readonly ref: string;
	readonly passEnv: Readonly<Record<string, string>>;
}

type PiCliService = (typeof PiCli)["Service"];

const agyEnv = (brief: Brief, childSession: ChildSession) => {
	if (!runsOnAgy(brief.model)) {
		return {};
	}

	return {
		[PI_OWNED_WORK_AGY_AGENT]: brief.readOnly ? "pi-read-only" : "pi-worker",
		[PI_OWNED_WORK_AGY_LOG]: agyLogOf(childSession),
	};
};

export const launch = (cli: PiCliService) => (request: LaunchRequest) => {
	const { brief, childSession, ref } = request;
	const { oomScoreAdj, env } = atLevel(request.level);

	const child: ChildPi = {
		...brief,
		session: childSession,
		ref,
		instructions: Option.map(brief.instructions, ({ text }) => text),
	};

	const briefPath = stagedBriefPath({ dir: childSession.dir, id: childSession.id, ref });

	return Effect.map(cli.launch(child), (argv): Pick<RunSpec, "name" | "argv" | "env"> => ({
		name: terminalNameOf(brief.name),
		argv: ["choom", "-n", oomScoreAdj, "--", ...argv],
		env: { ...request.passEnv, [PI_OWNED_WORK_BRIEF]: briefPath, ...env, ...agyEnv(brief, childSession) },
	}));
};
