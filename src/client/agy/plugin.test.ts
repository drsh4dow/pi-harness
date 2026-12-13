import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { pluginFiles, syncPlugin } from "./index.ts";

const contentOf = (path: string) =>
	Arr.findFirst(pluginFiles, (file) => file.path === path).pipe(Option.map((file) => file.content));

const parsed = Schema.decodeOption(Schema.fromJsonString(Schema.Json));

const manifestFields = Schema.decodeOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)));

const manifest = (content: string) =>
	Option.map(manifestFields(content), (fields) => ({ name: fields["name"], fields: Rec.keys(fields) }));

test("the plugin is its manifest, the root agent, the owner agent, the two leaf agents and the hooks, with nothing copied in", () => {
	expect(Arr.map(pluginFiles, ({ path }) => path)).toEqual([
		"plugin.json",
		"agents/pi-root.md",
		"agents/pi-owner.md",
		"agents/pi-leaf.md",
		"agents/pi-read-only.md",
		"hooks.json",
	]);
	expect(Option.flatMap(contentOf("plugin.json"), manifest)).toEqual(
		Option.some({ name: "pi-harness", fields: ["name", "displayName", "version", "description"] }),
	);
});

const agentRows: ReadonlyArray<{
	readonly name: string;
	readonly holds: string;
	readonly tools: Arr.NonEmptyReadonlyArray<string>;
}> = [
	{
		name: "pi-root",
		holds: "the root tools, which add ask_question to the leaf tools and leave out schedule",
		tools: [
			"read_file",
			"write_file",
			"edit_file",
			"run_command",
			"manage_task",
			"update_steps",
			"ask_question",
			"search_web",
		],
	},
	{
		name: "pi-owner",
		holds: "the leaf tools, with no ask_question, since an owner cannot ask its parent",
		tools: ["read_file", "write_file", "edit_file", "run_command", "manage_task", "update_steps", "search_web"],
	},
	{
		name: "pi-leaf",
		holds: "the leaf tools",
		tools: ["read_file", "write_file", "edit_file", "run_command", "manage_task", "update_steps", "search_web"],
	},
	{
		name: "pi-read-only",
		holds: "the leaf tools without write_file and edit_file",
		tools: ["read_file", "run_command", "manage_task", "update_steps", "search_web"],
	},
];

test.each(agentRows)("$name is a main agent, never a subagent, with exactly $holds", ({ name, tools: listed }) => {
	const agent = contentOf(`agents/${name}.md`).pipe(Option.getOrElse(() => ""));
	const [, frontmatter = "", body = ""] = Str.split(agent, "---\n");

	const [settings, tools = ""] = Str.split(frontmatter, "tools:\n");

	expect(Arr.filter(Str.split(settings, "\n"), (line) => !Str.startsWith("description: ")(line))).toEqual([
		`name: ${name}`,
		"mainAgent: true",
		"subagent: false",
		"",
	]);
	expect(Str.split(Str.trimEnd(tools), "\n")).toEqual(Arr.map(listed, (tool) => `  - ${tool}`));
	expect(body).toContain("injects");
});

test("hooks.json runs agy-hook from PATH at session start, before a command, edit or write, and after a read or command", () => {
	const hook = { type: "command", command: "agy-hook" };

	expect(Option.flatMap(contentOf("hooks.json"), parsed)).toEqual(
		Option.some({
			"pi-harness": {
				SessionStart: [hook],
				PreToolUse: [{ matcher: "run_command|edit_file|write_file", hooks: [hook] }],
				PostToolUse: [{ matcher: "read_file|run_command", hooks: [hook] }],
			},
		}),
	);
});

const scratch = scratchFolder("agy-plugin");

const shipped = Arr.sortWith(pluginFiles, ({ path }) => path, Order.String);

const filesUnder = (dir: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const entries = yield* fs.readDirectory(dir, { recursive: true });

		const paths = yield* Effect.filter(Arr.sort(entries, Order.String), (path) =>
			Effect.map(fs.stat(`${dir}/${path}`), ({ type }) => type === "File"),
		);

		return yield* Effect.forEach(paths, (path) =>
			Effect.all({
				path: Effect.succeed(path),
				content: fs.readFileString(`${dir}/${path}`),
				inode: Effect.map(fs.stat(`${dir}/${path}`), ({ ino }) => Option.getOrUndefined(ino)),
			}),
		);
	});

const contents = (files: ReadonlyArray<{ readonly path: string; readonly content: string }>) =>
	Arr.map(files, ({ path, content }) => ({ path, content }));

const pluginIn = (world: string) => `${world}/gemini/config/plugins/pi-harness`;

test("a sync writes the shipped plugin into the gemini dir and nowhere else, and a second sync writes nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = `${scratch}/fresh`;

			yield* syncPlugin({ geminiDir: `${world}/gemini` });
			const first = yield* filesUnder(world);
			yield* syncPlugin({ geminiDir: `${world}/gemini` });
			const second = yield* filesUnder(world);

			expect({ first: contents(first), second }).toEqual({
				first: Arr.map(shipped, ({ path, content }) => ({
					path: `gemini/config/plugins/pi-harness/${path}`,
					content,
				})),
				second: first,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a sync rewrites only a file that differs and leaves the files beside the plugin's own", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/stale`;
			const plugin = pluginIn(world);

			yield* syncPlugin({ geminiDir: `${world}/gemini` });
			yield* fs.writeFileString(`${plugin}/hooks.json`, "{}\n");
			yield* fs.writeFileString(`${plugin}/agents/pi-old.md`, "old\n");
			yield* fs.writeFileString(`${plugin}/plugin.json.42.tmp`, "another sync's temp file\n");

			const before = yield* filesUnder(plugin);
			yield* syncPlugin({ geminiDir: `${world}/gemini` });
			const after = yield* filesUnder(plugin);

			const rewritten = Arr.filter(after, (file) =>
				Arr.some(before, ({ path, inode }) => path === file.path && inode !== file.inode),
			);

			expect({ rewritten: Arr.map(rewritten, ({ path }) => path), files: contents(after) }).toEqual({
				rewritten: ["hooks.json"],
				files: Arr.sortWith(
					[
						...shipped,
						{ path: "agents/pi-old.md", content: "old\n" },
						{ path: "plugin.json.42.tmp", content: "another sync's temp file\n" },
					],
					({ path }) => path,
					Order.String,
				),
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("eight syncs racing into one gemini dir all succeed and leave the shipped plugin", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = `${scratch}/racing`;

			yield* Effect.all(
				Arr.makeBy(8, () => syncPlugin({ geminiDir: `${world}/gemini` })),
				{ concurrency: "unbounded" },
			);

			const synced = yield* filesUnder(pluginIn(world));

			expect(contents(synced)).toEqual(contents(shipped));
		}).pipe(Effect.provide(NodeServices.layer)),
	));
