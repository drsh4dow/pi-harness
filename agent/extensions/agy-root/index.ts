import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { agyRoot } from "#src/features/agy-root/index.ts";

export default function agyRootExtension(pi: ExtensionAPI) {
	agyRoot({ agentDir: `${import.meta.dirname}/../..`, env: process.env })(pi);
}
