import { expect, test } from "bun:test";

import { parseFrontmatter as piParseFrontmatter } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { parseFrontmatter } from "./frontmatter.ts";

const root = Bun.fileURLToPath(new URL("../../", import.meta.url));

const shippedFolders = [
	"agent/instructions",
	"agent/playbooks",
	"agent/principles",
	"agent/prompts",
	"agent/references",
	"agent/roles",
	"agent/skills",
	".pi/skills",
	"src/features/web",
];

const isShippedMarkdown = (file: string) => Str.endsWith(".md")(file) && !Str.includes("node_modules/")(file);

const markdownIn = Effect.fn("markdownIn")(function* (folder: string) {
	const fs = yield* FileSystem.FileSystem;
	const entries = yield* fs.readDirectory(`${root}${folder}`, { recursive: true });

	return Arr.map(Arr.filter(entries, isShippedMarkdown), (entry) => `${root}${folder}/${entry}`);
});

const parsedBoth = Effect.fn("parsedBoth")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;
	const text = yield* fs.readFileString(file);

	return { ours: { file, ...parseFrontmatter(text) }, pi: { file, ...piParseFrontmatter(text) } };
});

test("every shipped markdown file parses as pi parses it", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const files = yield* Effect.forEach(shippedFolders, markdownIn);
			const parsed = yield* Effect.forEach([`${root}agent/SYSTEM.md`, ...Arr.flatten(files)], parsedBoth);

			expect(parsed.length).toBeGreaterThan(150);
			expect(Arr.map(parsed, ({ ours }) => ours)).toEqual(Arr.map(parsed, ({ pi }) => pi));
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("edge cases of the split parse as pi parses them", () => {
	const cases = [
		"\uFEFF---\nname: a\n---\nbody",
		"---\r\nname: a\r\n---\r\nbody\r\nline",
		"---\rname: a\r---\rbody",
		"---\nname: a\nno closing line",
		"no frontmatter\n---\nname: a\n---",
		"---\n---\nempty frontmatter",
		"---\n# only a comment\n---\nbody",
		"---\nlist:\n  - one\n  - two\nflag: true\ncount: 3\n---\n\n  body  \n",
		"",
	];

	expect(Arr.map(cases, (text) => ({ text, ...parseFrontmatter(text) }))).toEqual(
		Arr.map(cases, (text) => ({ text, ...piParseFrontmatter(text) })),
	);
});

test("invalid YAML throws, as pi's parse does", () => {
	const broken = "---\nname: [unclosed\n---\nbody";

	expect(() => piParseFrontmatter(broken)).toThrow();
	expect(() => parseFrontmatter(broken)).toThrow();
});
