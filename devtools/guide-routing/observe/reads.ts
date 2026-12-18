import { stripFrontmatter } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

import type { Call, Trial } from "#devtools/guide-routing/contract.ts";
import { skillFilesIn } from "#src/client/pi/index.ts";
import { loadGuideIndex, readGuides } from "#src/features/loaded/index.ts";

export interface Guides {
	readonly keyAt: (file: string) => string | undefined;
	readonly markers: ReadonlyMap<string, string | undefined>;
}

const shortMarkers = (text: string) => {
	const lines = Arr.map(Str.split(stripFrontmatter(text), "\n"), (line) => Str.trim(line));

	return Arr.filter(lines, (line) => line.length >= 12 && line.length < 20);
};

export const guidesIn = Effect.fn("guidesIn")(function* ({ home, repo }: Trial) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const agentDir = `${home}/.pi/agent`;

	const folders = [
		`${agentDir}/skills`,
		`${repo}/.pi/skills`,
		`${home}/.agents/skills`,
		`${home}/.pi/src/features/web`,
	];

	const groups = yield* Effect.forEach(folders, skillFilesIn);
	const { guides } = yield* loadGuideIndex({ agentDir, skills: Arr.flatten(groups) });
	const paths = new Map<string, string>();
	const markers = new Map<string, string | undefined>();
	const sources = yield* readGuides(guides);

	for (const { kind, name, path: file, lines, text } of sources) {
		const key = `${kind}:${name}`;
		const canonical = yield* fs.realPath(file);

		paths.set(file, key);
		paths.set(canonical, key);

		for (const line of [...lines, ...shortMarkers(text)]) {
			if (!Str.startsWith("#")(line)) {
				markers.set(line, markers.has(line) && markers.get(line) !== key ? undefined : key);
			}
		}
	}

	const keyAt = (file: string) => {
		const name = Str.replace(/^@/u, "")(file);
		const resolved = Str.startsWith("~/")(name) ? path.resolve(home, Str.slice(2)(name)) : path.resolve(repo, name);

		return paths.get(resolved);
	};

	return { keyAt, markers } satisfies Guides;
});

const reader = /(?:^|[\s/;|&(])(?:cat|sed|head|tail|less|more|awk|nl|bat|rg|grep|python3?|node|bun|read)(?=\s|$)/u;
const stripPrefix = Str.replace(/^(?:[^:]+\.md:)?(?:\d+[: \t]+)?/u, "");

export const identify: {
	(call: Call): (guides: Guides) => Array<string>;
	(guides: Guides, call: Call): Array<string>;
} = Function.dual(2, ({ keyAt, markers }: Guides, call: Call): Array<string> => {
	if (!call.paired || call.error || Str.isEmpty(call.result)) {
		return [];
	}

	const { path } = call.args;

	if (call.name === "read" && Predicate.isString(path)) {
		const key = keyAt(path);

		return key === undefined ? [] : [key];
	}

	const { command } = call.args;

	if (call.name !== "bash" || !Predicate.isString(command) || !reader.test(command)) {
		return [];
	}

	const reads = new Set<string>();

	for (const line of Str.split(call.result, "\n")) {
		const text = Str.trim(line);
		const marker = markers.has(text) ? text : Str.trim(stripPrefix(text));
		const key = markers.get(marker);

		if (key !== undefined && !Str.includes(marker)(command)) {
			reads.add(key);
		}
	}

	return Arr.sort([...reads], Order.String);
});
