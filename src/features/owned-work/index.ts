import { agentDir } from "#src/client/pi/index.ts";
import { childExtensions } from "./child.ts";
import { ownedWorkWith } from "./session/index.ts";

export { childExtensions, inheritedEnv, Role, Roles, Self, selfFromEnv } from "./child.ts";

export { type StagedLaunch, stagedLaunches } from "./brief/index.ts";

export { entryKind } from "./recorded.ts";

export { aliases } from "./models.ts";

export { delegateGuidelines, ownerGuidelines, rootToolParams } from "./session/index.ts";

export const ownedWork = (env: Readonly<Record<string, string | undefined>>) =>
	ownedWorkWith(childExtensions)(agentDir(), env);
