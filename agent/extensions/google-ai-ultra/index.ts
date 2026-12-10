import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { googleAiUltra } from "#src/features/google-ai-ultra/index.ts";

export default function googleAiUltraExtension(pi: ExtensionAPI) {
	googleAiUltra(pi);
}
