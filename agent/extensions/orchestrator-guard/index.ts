import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { orchestratorGuard } from "#src/features/orchestrator-guard/index.ts";

export default function orchestratorGuardExtension(pi: ExtensionAPI) {
	orchestratorGuard(process.env)(pi);
}
