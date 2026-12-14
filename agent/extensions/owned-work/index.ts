import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { ownedWork, pathWithAgentBin } from "#src/features/owned-work/index.ts";

export default function ownedWorkExtension(pi: ExtensionAPI) {
	Object.assign(process.env, { PATH: pathWithAgentBin(process.env) });
	ownedWork(process.env)(pi);
}
