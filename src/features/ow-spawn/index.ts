import * as Layer from "effect/Layer";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { ghLayer } from "#src/client/github/index.ts";
import { piCliLayer, piSessionsLayer } from "#src/client/pi/index.ts";
import { claudeUsageFetchLayer } from "#src/client/providers/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { childExtensions } from "#src/features/owned-work/index.ts";
import { modelsLayer } from "./models.ts";

export { ow } from "./ow.ts";

export { owSpawn } from "./spawn.ts";

export const owSpawnLayer = Layer.mergeAll(
	modelsLayer,
	piCliLayer(childExtensions),
	piSessionsLayer,
	ghLayer,
	briefSourcesLayer,
	claudeUsageFetchLayer,
	sourceStampLayer,
);
