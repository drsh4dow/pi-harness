import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { LaunchHook } from "pi-antigravity-acp/src/agent.ts";
import { type Catalog, emptyCatalog } from "pi-antigravity-acp/src/catalog.ts";
import antigravityAcp from "pi-antigravity-acp/src/index.ts";
import { workerContext } from "pi-antigravity-acp/src/stream.ts";

export { PROVIDER as agyProvider } from "pi-antigravity-acp/src/catalog.ts";

export const agyBaseModel = "gemini-4-neon";

const firstCatalog: Catalog = {
	...emptyCatalog,
	models: [{ id: agyBaseModel, name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"] }],
};

export const registerAcp = ({
	pi,
	hook,
	worker,
}: {
	readonly pi: ExtensionAPI;
	readonly hook: LaunchHook;
	readonly worker: boolean;
}): void => {
	if (worker) {
		pi.on("context_with_system", workerContext);
	}

	antigravityAcp(pi, hook, firstCatalog);
};
