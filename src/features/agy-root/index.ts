import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { type Catalog, emptyCatalog } from "pi-antigravity-acp/src/catalog.ts";
import antigravityAcp from "pi-antigravity-acp/src/index.ts";

import {
	acpLaunch,
	agyBaseModel,
	buildHook,
	cacheHomeOf,
	globalRuleTextMessage,
	HarnessSession,
	harnessSessionOf,
	hookFiles,
	settingsNotObjectMessage,
	syncPlugin,
	syncSkillMask,
} from "#src/client/agy/index.ts";
import { controlSocketOf, ownProcess, piHost, reachable } from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";

interface Launcher {
	readonly agentDir: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}

const sessionLaunch = Effect.fn("sessionLaunch")(
	function* ({ agentDir, env }: Launcher) {
		const session = yield* harnessSessionOf(env);
		const path = yield* Path.Path;
		const agent = path.resolve(agentDir);
		const binDir = path.join(agent, "bin");
		const home = env["HOME"] ?? "~";
		const cacheHome = yield* Effect.fromOption(cacheHomeOf(env), () => "neither XDG_CACHE_HOME nor HOME is set");

		yield* buildHook(hookFiles(agent));
		yield* syncPlugin({ binDir, home });

		const skillMask = yield* syncSkillMask({ home, cacheHome });

		const socket = yield* HarnessSession.match(session, {
			Root: () => {
				const control = controlSocketOf(env, ownProcess());

				return Effect.map(reachable(control), (open) => (open ? Option.some(control) : Option.none()));
			},
			Leaf: () => Effect.succeedNone,
		});

		return acpLaunch({ session, skillMask, binDir, env, socket });
	},
	Effect.catchTags({
		SchemaError: ({ message }) => Effect.fail(`pi cannot tell which agy session to start from its env: ${message}`),
		AgyError: ({ args, why }) => Effect.fail(`${Arr.join(args, " ")} failed\n${why}`),
		GlobalRuleText: Function.flow(globalRuleTextMessage, Effect.fail),
		SettingsNotObject: Function.flow(settingsNotObjectMessage, Effect.fail),
		HookBundleError: ({ bundle, why }) => Effect.fail(`building ${bundle} failed\n${why}`),
		PlatformError: ({ message }) => Effect.fail(message),
	}),
);

const firstCatalog: Catalog = {
	...emptyCatalog,
	models: [{ id: agyBaseModel, name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"] }],
};

export const agyRoot = (launcher: Launcher) => (pi: ExtensionAPI) => {
	const host = piHost(Layer.provideMerge(sourceStampLayer, NodeServices.layer));

	antigravityAcp(
		pi,
		({ command }) => host.run(Effect.map(sessionLaunch(launcher), (launch) => ({ command, ...launch }))),
		firstCatalog,
	);
};
