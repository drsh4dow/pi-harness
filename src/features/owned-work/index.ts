import { agentDir } from "#src/client/pi/index.ts";
import { childExtensions, withAgentBin } from "./child.ts";
import { ownedWorkWith } from "./session/index.ts";

export { childExtensions, inheritedEnv, Role, Roles, Self, selfFromEnv } from "./child.ts";

export { type StagedLaunch, stagedLaunches } from "./brief/index.ts";

export { entryKind } from "./recorded.ts";

export { aliases } from "./models.ts";

export { commandSpec } from "./ledger/index.ts";

export { StartRequest, WorkRef } from "./work.ts";

export { delegateGuidelines, lastLevelGuideline, ownerGuidelines, toolParamsFor } from "./session/index.ts";

export const pathWithAgentBin = (env: Readonly<Record<string, string | undefined>>) =>
	withAgentBin(agentDir())(env).PATH;

export const ownedWork = (env: Readonly<Record<string, string | undefined>>) =>
	ownedWorkWith(childExtensions)(agentDir(), env);
