import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { buildHook, hookDrifted } from "#src/client/agy/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";

const [command = "", folder = ""] = process.argv.slice(2);
const files = { entry: `${folder}/entry.ts`, outfile: `${folder}/build/hook.js` };
const record = `${folder}/record.json`;

const build = buildHook(files).pipe(
	Effect.map(({ build }) => JSON.stringify(build)),
	Effect.tap((json) => Effect.promise(() => Bun.write(record, json))),
	Effect.catchTag("HookBundleError", ({ bundle, why }) =>
		Effect.succeed(`HookBundleError ${JSON.stringify({ bundle, why })}`),
	),
);

const drifted = Effect.flatMap(
	Effect.promise(() => Bun.file(record).json()),
	(saved) => Effect.map(hookDrifted(saved), (drift) => `drifted ${String(drift)}`),
);

const program = command === "build" ? build : drifted;

console.log(
	await Effect.runPromise(program.pipe(Effect.provide(Layer.provideMerge(sourceStampLayer, NodeServices.layer)))),
);
