import type { Provider } from "@earendil-works/pi-ai/models";
import { ModelRegistry, type ModelRuntime, SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";

export { loadSkills } from "@earendil-works/pi-coding-agent";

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

export const openModelRegistry = ({
	create,
	providers,
}: {
	readonly create: () => Promise<ModelRuntime>;
	readonly providers: () => Iterable<Provider>;
}) =>
	Effect.acquireRelease(
		Effect.tryPromise({ try: create, catch: (cause) => `pi's model registry did not load: ${String(cause)}` }),
		(created) => Effect.promise(() => created.settleCredentialWrites()),
	).pipe(
		Effect.map((runtime) => {
			const registry = new ModelRegistry(runtime);

			for (const provider of providers()) {
				registry.registerProvider(provider);
			}

			return registry;
		}),
	);
