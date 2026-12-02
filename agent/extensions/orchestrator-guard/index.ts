import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { orchestratorGuard } from "#src/features/orchestrator-guard/index.ts";

export default function orchestratorGuardExtension(pi: ExtensionAPI) {
	pi.on("tool_call", orchestratorGuard(process.env));
}
