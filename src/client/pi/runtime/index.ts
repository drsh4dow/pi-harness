import { getAgentDir } from "@earendil-works/pi-coding-agent";

export { loadSkills } from "@earendil-works/pi-coding-agent";

export { piSessionsLayer } from "./sessions.ts";

export const agentDir = () => getAgentDir();

export const sessionsFolder = () => `${getAgentDir()}/sessions`;
