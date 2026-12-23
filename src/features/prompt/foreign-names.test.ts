import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";

const harness = Bun.fileURLToPath(new URL("../../..", import.meta.url));

const foreign =
	/subagent_type|run_in_background|generalPurpose|cloud_base_branch|environment: "|\bTask (?:tool|subagent)|`Task`|AskQuestion|todolist|\b(?:Ask|agent) mode\b|(?<!`std\.json\.)\bCursor\b|\.cursor\b|cursor-team-kit|`\/loop\b|\.mdc\b|principle skill/u;

const hitsIn = (file: string, text: string) =>
	Arr.flatMap(Str.split("\n")(text), (line, index) =>
		foreign.test(line) ? [`${file}:${String(index + 1)}: ${Str.slice(0, 80)(Str.trim(line))}`] : [],
	);

test("a Blood JSON cursor is a type, but a Cursor instruction on the same line is still foreign", () => {
	expect(hitsIn("f.md", "Use `std.json.Cursor.new(bytes)` or `std.json.Cursor` here.")).toEqual([]);
	expect(hitsIn("f.md", "Open `std.json.Cursor` in Cursor.")).toHaveLength(1);
});

test("Cursor tools and paths are foreign, but installed pstack workflows are not", () => {
	const lines = [
		"Spawn a Task subagent with `subagent_type: generalPurpose`.",
		"Start one delegate per angle and group them.",
		"Read the **swarm** skill from pstack.",
		"Write `.cursor/skills/verify-app/SKILL.md`.",
		"Per the **prove-it-works** principle skill.",
	];

	const text = Arr.join(lines, "\n");

	expect(Arr.map(hitsIn("f.md", text), Str.slice(0, 7))).toEqual(["f.md:1:", "f.md:4:", "f.md:5:"]);
});

const promptFolders = [
	"agent/principles",
	"agent/playbooks",
	"agent/skills",
	"agent/instructions",
	"agent/references",
	"src/features",
];

const isPromptFile = (file: string) => Str.endsWith(".md")(file) && !Str.includes("node_modules")(file);

const hitsUnder = Effect.fn("hitsUnder")(function* (root: string) {
	const fs = yield* FileSystem.FileSystem;

	const listed = yield* Effect.forEach(promptFolders, (folder) =>
		Effect.gen(function* () {
			const files = (yield* fs.exists(`${root}${folder}`))
				? yield* fs.readDirectory(`${root}${folder}`, { recursive: true })
				: [];

			return Arr.map(Arr.filter(files, isPromptFile), (file) => `${folder}/${file}`);
		}),
	);

	const hits = yield* Effect.forEach(Arr.sort(Arr.flatten(listed), Order.String), (file) =>
		Effect.map(fs.readFileString(`${root}${file}`), (text) => hitsIn(file, text)),
	);

	return Arr.flatten(hits);
});

const scratch = scratchFolder("foreign-names-test");

test("scan reference trees and playbooks", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			yield* fs.makeDirectory(`${scratch}/agent/references/example`, { recursive: true });
			yield* fs.writeFileString(`${scratch}/agent/references/example.md`, "Spawn a `Task` per angle.");
			yield* fs.writeFileString(`${scratch}/agent/references/example/notes.md`, "Ask with AskQuestion.");

			yield* fs.makeDirectory(`${scratch}/agent/playbooks`, { recursive: true });
			yield* fs.writeFileString(`${scratch}/agent/playbooks/work.md`, "Use `watch`.\nStart `/loop 1h`.");

			const hits = yield* hitsUnder(`${scratch}/`);

			expect(Arr.map(hits, Str.replace(/: .*$/u, ""))).toEqual([
				"agent/playbooks/work.md:2",
				"agent/references/example.md:1",
				"agent/references/example/notes.md:1",
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("no skill, instructions file, or reference names a tool, path or skill of another harness", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const hits = yield* hitsUnder(harness);

			expect(hits).toEqual([]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
