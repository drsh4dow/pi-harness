import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { agentFolderEnv, ownedWork } from "#src/features/owned-work/index.ts";

export default function ownedWorkExtension(pi: ExtensionAPI) {
	const cwd = process.cwd();

	Object.assign(process.env, agentFolderEnv({ env: process.env, cwd }));
	ownedWork({ env: process.env, cwd })(pi);
}
