import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import {
	type AgyError,
	agyModel,
	buildHook,
	globalRuleTextMessage,
	hookFiles,
	launchArgs,
	rootSessionEnv,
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
	const namesModel = Arr.some(args, (arg) => arg === "--model" || Str.startsWith("--model=")(arg));

	return {
		args: launchArgs({
			agent: "pi-root",
			settings: sessionSettings({ workspace: cwd, writes: "outside-workspace" }),
			args: namesModel ? args : ["--model", agyModel, ...args],
		}),
		env: rootSessionEnv({ binDir, env }),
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
