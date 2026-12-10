import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import {
	type LeafSession,
	acpLaunch,
	geminiDirOf,
	leafSessionOf,
	registerAcp,
	syncPlugin,
	syncSkillMask,
} from "#src/client/agy/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { cacheHomeOf, variable } from "#src/primitives/env.ts";

interface Launcher {
	readonly agentDir: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}

export const leafLaunch = Effect.fn("leafLaunch")(
	function* ({ agentDir, env, session }: Launcher & { readonly session: LeafSession }) {
		const path = yield* Path.Path;
		const folders = Option.all({ home: variable(env)("HOME"), cacheHome: cacheHomeOf(env) });
		const { home, cacheHome } = yield* Effect.fromOption(folders, () => "pi cannot start agy: HOME is not set");
		const geminiDir = geminiDirOf(cacheHome);

		yield* syncPlugin({ geminiDir });

		const skillMask = yield* syncSkillMask({ home, cacheHome });

		return acpLaunch({ session, geminiDir, skillMask, binDir: path.resolve(agentDir, "bin"), env });
	},
	Effect.catchTag("PlatformError", ({ message }) =>
		Effect.fail(`pi cannot lay out agy's plugin and skill mask: ${message}`),
	),
);

export const agyLeaf = (launcher: Launcher) => (pi: ExtensionAPI) => {
	const session = leafSessionOf(launcher.env);

	if (Option.isNone(session)) {
		return;
	}

	const host = piHost(NodeServices.layer);
	const launch = leafLaunch({ ...launcher, session: session.value });

	registerAcp({
		pi,
		hook: ({ command }) => host.run(Effect.map(launch, ({ args, env }) => ({ command, args, env }))),
	});
};
