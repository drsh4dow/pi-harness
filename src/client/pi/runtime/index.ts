import { SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";

export { loadProjectContextFiles, loadSkills } from "@earendil-works/pi-coding-agent";

export { piSessionsLayer } from "./sessions.ts";

export const agentDir = () => getAgentDir();

export const sessionsFolder = () => `${getAgentDir()}/sessions`;

export const compactionEnabled = ({
	cwd,
	settings,
}: {
	readonly cwd: string;
	readonly settings: Parameters<typeof SettingsManager.create>[2];
}) => SettingsManager.create(cwd, getAgentDir(), settings).getCompactionEnabled();
