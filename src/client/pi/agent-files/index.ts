import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

export interface MarkdownFile {
	readonly name: string;
	readonly path: string;
}

export const agentFileText = Effect.fn("agentFileText")(function* (path: string) {
	const fs = yield* FileSystem.FileSystem;

	return yield* fs.readFileString(path);
});

export const skillFilesIn = Effect.fn("skillFilesIn")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = (yield* fs.exists(dir)) ? yield* fs.readDirectory(dir) : [];
	const holdsSkill = (name: string) => Effect.orElseSucceed(fs.exists(`${dir}/${name}/SKILL.md`), () => false);

	const skills = yield* Effect.filter(names, holdsSkill, { concurrency: "unbounded" });

	return Arr.map(skills, (name): MarkdownFile => ({ name, path: `${dir}/${name}/SKILL.md` }));
});
