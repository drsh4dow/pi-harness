import { agentDir } from "#src/client/pi/index.ts";
import { resolvePath } from "#src/primitives/env.ts";
import { childExtensions, withAgentBin } from "./child.ts";
import { ownedWorkWith } from "./session/index.ts";

export { childExtensions, inheritedEnv, Role, Roles, Self, selfFromEnv } from "./child.ts";

export { type StagedLaunch, stagedLaunches } from "./brief/index.ts";

export { entryKind } from "./recorded.ts";

export { aliases } from "./models.ts";

export { commandSpec } from "./ledger/index.ts";

export { StartRequest, WorkRef } from "./work.ts";

export { delegateGuidelines, lastLevelGuideline, ownerGuidelines, toolParamsFor } from "./session/index.ts";

interface Started {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly cwd: string;
}

const agentDirFrom = (cwd: string) => resolvePath(cwd)(agentDir());

export const agentFolderEnv = ({ env, cwd }: Started) => {
	const folder = agentDirFrom(cwd);
	const path = withAgentBin(folder)(env).PATH;

	return env["PI_CODING_AGENT_DIR"] === undefined ? { PATH: path } : { PATH: path, PI_CODING_AGENT_DIR: folder };
};

export const ownedWork = ({ env, cwd }: Started) => ownedWorkWith(childExtensions)(agentDirFrom(cwd), env);
