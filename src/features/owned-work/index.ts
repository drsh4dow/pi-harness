import * as Option from "effect/Option";

import { agentDir } from "#src/client/pi/index.ts";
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
}

export const agentFolderEnv = ({ env, cwd }: Started) => {
	const folder = resolvePath(cwd)(agentDir(env));
	const path = agentBinPath(folder)(env["PATH"]);

	return {
		agentDir: folder,
		env: Option.isSome(variable(env)("PI_CODING_AGENT_DIR"))
			? { PATH: path, PI_CODING_AGENT_DIR: folder }
			: { PATH: path },
	};
};

export const ownedWork = ({ env, agentDir: folder }: { readonly env: Env; readonly agentDir: string }) =>
	ownedWorkWith(childExtensions)(folder, env);
