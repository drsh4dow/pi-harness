import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { git } from "#src/client/git/index.ts";
import { skillFilesIn } from "#src/client/pi/index.ts";
import { readGuides } from "#src/features/loaded/index.ts";
import { keyOf, libraryOf } from "./guides.ts";

const root = Str.replace(/\/devtools\/usage$/u, "")(import.meta.dirname);

const guideFolders = [
	["agent/skills", "skill"],
	["src/features/web", "skill"],
	["docs/pstack/playbooks", "playbook"],
	["docs/pstack/principles", "principle"],
	["agent/playbooks", "playbook"],
	["agent/principles", "principle"],
] as const;

const history = [...guideFolders, ["docs/pstack/skills", "skill"]] as const;

const gitInRoot = (args: ReadonlyArray<string>) => Effect.option(git({ args: ["-C", root, ...args] }));

const touched = (log: string) => {
	let commit = "";

	return Arr.flatMap(Str.split(log, "\n"), (line) => {
		if (Str.startsWith("@")(line)) {
			commit = Str.slice(1)(line);

			return [];
		}

		const folder = Arr.findFirst(history, ([dir]) => Str.startsWith(`${dir}/`)(line));

		if (Option.isNone(folder)) {
			return [];
		}

		const [dir, kind] = folder.value;
		const pattern = kind === "skill" ? /^(?<name>[^/]+)\/SKILL\.md$/u : /^(?<name>[^/]+)\.md$/u;
		const name = pattern.exec(Str.slice(dir.length + 1)(line))?.groups?.["name"];

		return name === undefined ? [] : [{ kind, name, object: `${commit}:${line}` }];
	});
};

const pastGuides = Effect.gen(function* () {
	const log = yield* gitInRoot(["log", "--format=@%H", "--name-only", "--", ...Arr.map(history, ([dir]) => dir)]);

	const versions = yield* log.pipe(
		Option.getOrElse(() => ""),
		touched,
		Effect.forEach(
			({ kind, name, object }) =>
				Effect.map(
					gitInRoot(["show", object]),
					Option.map((text) => ({ kind, name, text })),
				),
			{ concurrency: 16 },
		),
	);

	return Arr.getSomes(versions);
});

const markdownFiles = Effect.fn("markdownFiles")(function* (dir: string) {
	const fs = yield* FileSystem.FileSystem;
	const names = (yield* fs.exists(dir)) ? yield* fs.readDirectory(dir) : [];

	return Arr.map(Arr.filter(names, Str.endsWith(".md")), (name) => ({
		name: Str.slice(0, -3)(name),
		path: `${dir}/${name}`,
	}));
});

export const todayGuides = Effect.gen(function* () {
	const groups = yield* Effect.forEach(guideFolders, ([folder, kind]) =>
		Effect.gen(function* () {
			const files = yield* (kind === "skill" ? skillFilesIn : markdownFiles)(`${root}/${folder}`);
			const texts = yield* readGuides(files);

			return Arr.map(texts, (file) => ({ ...file, kind }));
		}),
	);

	return Arr.dedupeWith(Arr.flatten(groups), (left, right) => keyOf(left) === keyOf(right));
});

export const libraryOnDisk = Effect.gen(function* () {
	const [today, past] = yield* Effect.all([todayGuides, pastGuides], { concurrency: 2 });

	return libraryOf({ today, past });
});
