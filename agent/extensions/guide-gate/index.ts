import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { guideGate } from "#src/features/guide-gate/index.ts";

export default function guideGateExtension(pi: ExtensionAPI) {
	guideGate(process.env)(pi);
}
