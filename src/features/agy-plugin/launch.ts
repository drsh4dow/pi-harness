import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import {
	type AgyError,
	agyModel,
	buildHook,
	globalRuleTextMessage,
	hookFiles,
	launchArgs,
	PI_HARNESS_AGY,
	PI_OWNED_WORK_ROLE,
	sessionSettings,
	syncPlugin,
} from "#src/client/agy/index.ts";
import { passthrough } from "#src/client/child-process/index.ts";

type Environment = Readonly<Record<string, string | undefined>>;

interface Launch {
	readonly binDir: string;
	readonly cwd: string;
	readonly env: Environment;
	readonly args: ReadonlyArray<string>;
}

interface LaunchPlan {
	readonly args: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string>>;
}

export const launchPlan = ({ binDir, cwd, env, args }: Launch): LaunchPlan => {
	const inherited = Rec.filterMap(env, (value, key) =>
		value === undefined || Str.startsWith("PI_OWNED_WORK_")(key) ? Result.failVoid : Result.succeed(value),
	);

	const path = env["PATH"] ?? "";
	const namesModel = Arr.some(args, (arg) => arg === "--model" || Str.startsWith("--model=")(arg));

	return {
		args: launchArgs({
			agent: "pi-root",
			settings: sessionSettings({ workspace: cwd, writes: "outside-workspace" }),
			args: namesModel ? args : ["--model", agyModel, ...args],
		}),
		env: {
			...inherited,
			[PI_HARNESS_AGY]: "1",
			[PI_OWNED_WORK_ROLE]: "root",
			PATH: path === "" ? binDir : `${binDir}:${path}`,
		},
	};
};

const notLaunched = ({ args, why }: AgyError) =>
	Effect.as(Console.error(`pi-agy: ${Arr.join(args, " ")} failed\n${why}`), 1);

const unbuilt = ({ bundle, why }: { readonly bundle: string; readonly why: string }) =>
	Effect.as(Console.error(`pi-agy: building ${bundle} failed\n${why}`), 1);

export const piAgy = ({ home, ...launch }: Launch & { readonly home: string }) => {
	const agy = passthrough({ binary: "agy", ...launchPlan(launch) });

	return Effect.flatMap(Path.Path, (path) => buildHook(hookFiles(path.dirname(launch.binDir)))).pipe(
		Effect.andThen(syncPlugin({ binDir: launch.binDir, home })),
		Effect.andThen(agy),
		Effect.catchTags({
			AgyError: notLaunched,
			GlobalRuleText: (error) => Effect.as(Console.error(`pi-agy: ${globalRuleTextMessage(error)}`), 1),
			HookBundleError: unbuilt,
		}),
	);
};
