import * as Option from "effect/Option";

import { type Owner, PI_OWNED_WORK_SOCK, controlSocketOf, ownProcess } from "#src/client/control-socket/index.ts";
import { agentDir } from "#src/client/pi/index.ts";
import { publishAllowed } from "#src/features/publish/index.ts";
import { resolvePath, variable } from "#src/primitives/env.ts";
import { agentBinPath, childExtensions } from "./child.ts";
import { ownedWorkWith } from "./session/index.ts";

export { childExtensions, inheritedEnv, Role, Roles, Self, selfFromEnv } from "./child.ts";

export { type StagedLaunch, stagedLaunches } from "./brief/index.ts";

export { entryKind } from "./recorded.ts";

export { aliases } from "./models.ts";

export { delegateGuidelines, lastLevelGuideline, ownerGuidelines, toolParamsFor } from "./session/index.ts";

type Env = Readonly<Record<string, string | undefined>>;

interface Started {
	readonly env: Env;
	readonly cwd: string;
	readonly owner?: Owner;
}

const rootIdentity = (env: Env, owner: Owner) =>
	publishAllowed(env) ? { PI_OWNED_WORK_ROLE: "root", [PI_OWNED_WORK_SOCK]: controlSocketOf({ env, owner }) } : {};

export const agentFolderEnv = ({ env, cwd, owner = ownProcess() }: Started) => {
	const folder = resolvePath(cwd)(agentDir());
	const path = agentBinPath(folder)(env["PATH"]);
	const agentFolder = Option.isSome(variable(env)("PI_CODING_AGENT_DIR")) ? { PI_CODING_AGENT_DIR: folder } : {};

	return {
		agentDir: folder,
		env: { PATH: path, ...agentFolder, ...rootIdentity(env, owner) },
	};
};

export const ownedWork = ({ env, agentDir: folder }: { readonly env: Env; readonly agentDir: string }) =>
	ownedWorkWith(childExtensions)(folder, env);
