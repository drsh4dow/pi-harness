import type { Provider } from "@earendil-works/pi-ai/models";
import { ModelRegistry, type ModelRuntime, SettingsManager, getAgentDir } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

export { loadSkills } from "@earendil-works/pi-coding-agent";

export interface MarkdownFile {
	readonly name: string;
	readonly path: string;
}

export const agentFileText = Effect.fn("agentFileText")(function* (path: string) {
	const fs = yield* FileSystem.FileSystem;

	return yield* fs.readFileString(path);
});

export const markdownIn = Effect.fn("markdownIn")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = (yield* fs.exists(dir)) ? yield* fs.readDirectory(dir) : [];

	return Arr.map(Arr.filter(names, Str.endsWith(".md")), (name): MarkdownFile => ({
		name: Str.slice(0, -3)(name),
		path: `${dir}/${name}`,
	}));
});

export const skillFilesIn = Effect.fn("skillFilesIn")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = (yield* fs.exists(dir)) ? yield* fs.readDirectory(dir) : [];
	const holdsSkill = (name: string) => Effect.orElseSucceed(fs.exists(`${dir}/${name}/SKILL.md`), () => false);

	const skills = yield* Effect.filter(names, holdsSkill, { concurrency: "unbounded" });

	return Arr.map(skills, (name): MarkdownFile => ({ name, path: `${dir}/${name}/SKILL.md` }));
});

export const agentDir = () => getAgentDir();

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
