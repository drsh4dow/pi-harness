import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { LaunchHook } from "pi-antigravity-acp/src/agent.ts";
import { type Catalog, emptyCatalog } from "pi-antigravity-acp/src/catalog.ts";
import antigravityAcp from "pi-antigravity-acp/src/index.ts";

export { PROVIDER as agyProvider } from "pi-antigravity-acp/src/catalog.ts";

export const agyBaseModel = "gemini-4-neon";

const firstCatalog: Catalog = {
	...emptyCatalog,
	models: [{ id: agyBaseModel, name: "Gemini 4 Neon", efforts: ["low", "medium", "high", "xhigh"] }],
};

export const registerAcp = ({ pi, hook }: { readonly pi: ExtensionAPI; readonly hook: LaunchHook }): void => {
	antigravityAcp(pi, hook, firstCatalog);
};
