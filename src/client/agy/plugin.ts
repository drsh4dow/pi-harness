import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";

export class AgyError extends Schema.TaggedError<AgyError, { readonly brand: unique symbol }>()("AgyError", {
	args: Schema.Array(Schema.String),
	why: Schema.String,
}) {}

const agy = (args: ReadonlyArray<string>) =>
	stdoutOf({
		command: ChildProcess.make("agy", args, { stdin: Stream.empty }),
		failed: (why, stdout) => AgyError.make({ args: ["agy", ...args], why: Str.trim(`${stdout}\n${why}`) }),
	});

export const installPlugin = (dir: string) =>
	Effect.asVoid(Effect.andThen(agy(["plugin", "validate", dir, "--strict"]), agy(["plugin", "install", dir])));

export interface PluginFile {
	readonly path: string;
	readonly content: string;
}

export const stagePlugin = Effect.fn("stagePlugin")(function* (files: ReadonlyArray<PluginFile>) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "pi-agy-plugin-" });

	yield* Effect.forEach(files, (file) => {
		const target = path.join(dir, file.path);

		return Effect.andThen(
			fs.makeDirectory(path.dirname(target), { recursive: true }),
			fs.writeFileString(target, file.content),
		);
	});

	return dir;
});

export const ruleFileByteLimit = 24_000;

const globalRuleFiles = [
	".gemini/AGENTS.md",
	".gemini/GEMINI.md",
	".gemini/config/AGENTS.md",
	".gemini/config/GEMINI.md",
];

export const oversizedRuleFiles = Effect.fn("oversizedRuleFiles")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;

	const sized = yield* Effect.forEach(globalRuleFiles, (file) => {
		const path = `${home}/${file}`;

		return Effect.option(Effect.map(fs.stat(path), ({ size }) => ({ path, bytes: Number(size) })));
	});

	return Arr.filter(Arr.getSomes(sized), ({ bytes }) => bytes > ruleFileByteLimit);
});
