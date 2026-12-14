import { CONFIG_DIR_NAME, SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { variable, withoutTrailingSlash } from "#src/primitives/env.ts";

export { loadSkills } from "@earendil-works/pi-coding-agent";

export { piSessionsLayer } from "./sessions.ts";

export const agentDir = (env?: Readonly<Record<string, string | undefined>>): string => {
	if (env === undefined) {
		return getAgentDir();
	}

	const home = variable(env)("HOME");
	const configured = variable(env)("PI_CODING_AGENT_DIR");

	if (Option.isNone(configured)) {
		return Option.match(home, {
			onNone: getAgentDir,
			onSome: (dir) => `${withoutTrailingSlash(dir)}/${CONFIG_DIR_NAME}/agent`,
		});
	}

	if (configured.value === "~") {
		return Option.getOrElse(home, () => configured.value);
	}

	if (Str.startsWith("~/")(configured.value)) {
		return Option.match(home, {
			onNone: () => configured.value,
			onSome: (dir) => `${withoutTrailingSlash(dir)}${Str.slice(1)(configured.value)}`,
		});
	}

	return configured.value;
};

export const sessionsFolder = () => `${getAgentDir()}/sessions`;

export const compactionEnabled = ({
	cwd,
	settings,
}: {
	readonly cwd: string;
	readonly settings: Parameters<typeof SettingsManager.create>[2];
}) => SettingsManager.create(cwd, getAgentDir(), settings).getCompactionEnabled();
