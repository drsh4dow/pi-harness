import { agentDir } from "#src/client/pi/index.ts";
import { childExtensions } from "./child.ts";
import { ownedWorkWith } from "./session/index.ts";

export {
	childExtensions,
	childRoles,
	inheritedEnv,
	launch,
	readReply,
	Role,
	Roles,
	Self,
	selfFromEnv,
	withAgentBin,
} from "./child.ts";

export { type Caller, delegateParams, type StagedLaunch, stagedLaunches } from "./brief/index.ts";

export { Out, workLabel } from "./ledger/index.ts";

export { entryKind } from "./recorded.ts";

export { outcomeOf } from "./review/index.ts";

export {
	ControlTool,
	delegateGuidelines,
	delegateStart,
	newAgentKey,
	ownerGuidelines,
	rootSlices,
} from "./session/index.ts";

export { aliases, modelTable, runsOnAgy } from "./models.ts";

export type { DelegateOutcome } from "./work.ts";

export const ownedWork = (env: Readonly<Record<string, string | undefined>>) =>
	ownedWorkWith(childExtensions)(agentDir(), env);
