import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { type Catalog, emptyCatalog } from "pi-antigravity-acp/src/catalog.ts";
import antigravityAcp from "pi-antigravity-acp/src/index.ts";

import {
	agyBaseModel,
	buildHook,
	globalRuleTextMessage,
	hookFiles,
	rootSessionEnv,
	syncPlugin,
} from "#src/client/agy/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";

interface Root {
	readonly agentDir: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}

const rootLaunch = Effect.fn("rootLaunch")(
	function* ({ agentDir, env }: Root) {
		const path = yield* Path.Path;
		const agent = path.resolve(agentDir);
		const binDir = path.join(agent, "bin");

		yield* buildHook(hookFiles(agent));
		yield* syncPlugin({ binDir, home: env["HOME"] ?? "~" });

		return {
			args: ["acp", "--agent", "pi-root", "--dangerously-skip-permissions"],
			env: rootSessionEnv({ binDir, env }),
		};
	},
	Effect.catchTags({
		AgyError: ({ args, why }) => Effect.fail(`${Arr.join(args, " ")} failed\n${why}`),
		GlobalRuleText: Function.flow(globalRuleTextMessage, Effect.fail),
		HookBundleError: ({ bundle, why }) => Effect.fail(`building ${bundle} failed\n${why}`),
		PlatformError: ({ message }) => Effect.fail(message),
	}),
);

const firstCatalog: Catalog = {
	...emptyCatalog,
	models: [{ id: agyBaseModel, name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"] }],
};

export const agyRoot = (root: Root) => (pi: ExtensionAPI) => {
	const host = piHost(Layer.provideMerge(sourceStampLayer, NodeServices.layer));

	antigravityAcp(
		pi,
		({ command }) => host.run(Effect.map(rootLaunch(root), (launch) => ({ command, ...launch }))),
		firstCatalog,
	);
};
