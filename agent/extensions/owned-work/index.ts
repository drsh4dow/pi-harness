import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { agentFolderEnv, ownedWork } from "#src/features/owned-work/index.ts";

export default function ownedWorkExtension(pi: ExtensionAPI) {
	const { agentDir, env } = agentFolderEnv({ env: process.env, cwd: process.cwd() });

	Object.assign(process.env, env);
	ownedWork({ agentDir, env: process.env })(pi);
}
