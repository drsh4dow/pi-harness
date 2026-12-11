import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { agy } from "#src/features/agy/index.ts";

export default function agyExtension(pi: ExtensionAPI) {
	agy({ agentDir: `${import.meta.dirname}/../..`, env: process.env })(pi);
}
