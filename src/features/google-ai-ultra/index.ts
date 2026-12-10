import type { ProviderConfig } from "@earendil-works/pi-coding-agent";

import { googleAiUltraPricedModels } from "#src/client/pi/index.ts";

export const googleAiUltra = (pi: { readonly registerProvider: (name: string, config: ProviderConfig) => void }) => {
	pi.registerProvider("google-ai-ultra", { models: googleAiUltraPricedModels() });
};
