import type { ExtensionAPI, SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { piHost } from "#src/client/pi/index.ts";
import { Store, cacheRootOf, noStoreLayer, storeLayer } from "#src/client/web-cache/index.ts";
import { webLayer } from "#src/client/web/index.ts";
import { chargesInSession } from "./charges.ts";
import { webTools } from "./tools.ts";

export const skillPaths = [import.meta.dirname];

export const web =
	(env: Readonly<Record<string, string | undefined>>) =>
	(
		pi: Pick<ExtensionAPI, "registerTool" | "appendUsage"> & {
			readonly on: {
				(event: "session_start", handler: (event: SessionStartEvent) => Promise<void>): void;
				(event: "resources_discover", handler: () => { readonly skillPaths: Array<string> }): void;
				(event: "session_shutdown", handler: (event: SessionShutdownEvent) => Promise<void>): void;
			};
		},
	) => {
		const store = Option.match(cacheRootOf(env), {
			onNone: () => noStoreLayer,
			onSome: (root) => storeLayer(root).pipe(Layer.provide(NodeServices.layer)),
		});

		const runtime = webLayer.pipe(Layer.provide(chargesInSession(pi)), Layer.merge(store), piHost);

		for (const tool of webTools(runtime)) {
			pi.registerTool(tool);
		}

		pi.on("session_start", () => runtime.run(Effect.flatMap(Store, ({ prune }) => prune)));
		pi.on("resources_discover", () => ({ skillPaths }));
		pi.on("session_shutdown", () => runtime.dispose());
	};
