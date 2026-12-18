import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

export interface MarkdownFile {
	readonly name: string;
	readonly path: string;
}

export const agentFileText = Effect.fn("agentFileText")(function* (path: string) {
	const fs = yield* FileSystem.FileSystem;

	return yield* fs.readFileString(path);
});

const namesIn = (fs: FileSystem.FileSystem, dir: string) =>
	fs.readDirectory(dir).pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])));

export const markdownFilesIn = Effect.fn("markdownFilesIn")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = yield* namesIn(fs, dir);
	const suffix = ".md";
	const markdown = Arr.filter(names, Str.endsWith(suffix));

	const isFile = (name: string) =>
		fs.stat(`${dir}/${name}`).pipe(
			Effect.map(({ type }) => type === "File"),
			Effect.orElseSucceed(() => false),
		);

	const files = yield* Effect.filter(markdown, isFile, { concurrency: 16 });

	return Arr.map(files, (file): MarkdownFile => ({
		name: Str.slice(0, -suffix.length)(file),
		path: `${dir}/${file}`,
	}));
});

export const skillFilesIn = Effect.fn("skillFilesIn")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = yield* namesIn(fs, dir);
	const holdsSkill = (name: string) => Effect.orElseSucceed(fs.exists(`${dir}/${name}/SKILL.md`), () => false);

	const skills = yield* Effect.filter(names, holdsSkill, { concurrency: "unbounded" });

	return Arr.map(skills, (name): MarkdownFile => ({ name, path: `${dir}/${name}/SKILL.md` }));
});
