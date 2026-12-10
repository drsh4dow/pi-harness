import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { agyLeaf } from "#src/features/agy/index.ts";

export default function agyLeafExtension(pi: ExtensionAPI) {
	agyLeaf({ agentDir: `${import.meta.dirname}/../..`, env: process.env })(pi);
}
