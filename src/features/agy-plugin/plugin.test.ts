import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agentTools } from "#src/client/agy/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { pluginFiles, ruleFileWarnings } from "./plugin.ts";

const hookCommand = "/pi/agent/bin/agy-hook";

const files = pluginFiles({ hookCommand });

const contentOf = (path: string) =>
	Arr.findFirst(files, (file) => file.path === path).pipe(Option.map((file) => file.content));

const parsed = Schema.decodeOption(Schema.fromJsonString(Schema.Json));

const manifestFields = Schema.decodeOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)));

const manifest = (content: string) =>
	Option.map(manifestFields(content), (fields) => ({ name: fields["name"], fields: Rec.keys(fields) }));

test("the plugin is its manifest, the two agents and the hooks, with nothing copied in", () => {
	expect(Arr.map(files, ({ path }) => path)).toEqual([
		"plugin.json",
		"agents/pi-root.md",
		"agents/pi-leaf.md",
		"hooks.json",
	]);
	expect(Option.flatMap(contentOf("plugin.json"), manifest)).toEqual(
		Option.some({ name: "pi-harness", fields: ["name", "displayName", "version", "description"] }),
	);
});

test.each(["pi-root", "pi-leaf"])("%s is a main agent, never a subagent, with exactly the shared tools", (name) => {
	const [, frontmatter = "", body = ""] = Str.split(
		Option.getOrElse(contentOf(`agents/${name}.md`), () => ""),
		"---\n",
	);

	const [settings, tools = ""] = Str.split(frontmatter, "tools:\n");

	expect(Arr.filter(Str.split(settings, "\n"), (line) => !Str.startsWith("description: ")(line))).toEqual([
		`name: ${name}`,
		"mainAgent: true",
		"subagent: false",
		"",
	]);
	expect(Str.split(Str.trimEnd(tools), "\n")).toEqual(Arr.map(agentTools, (tool) => `  - ${tool}`));
	expect(body).toContain("injects");
});

test("hooks.json runs the hook command at session start and around every tool call", () => {
	const hook = { type: "command", command: hookCommand };
	const onEveryTool = [{ matcher: "*", hooks: [hook] }];

	expect(Option.flatMap(contentOf("hooks.json"), parsed)).toEqual(
		Option.some({ "pi-harness": { SessionStart: [hook], PreToolUse: onEveryTool, PostToolUse: onEveryTool } }),
	);
});

const scratch = scratchFolder("agy-plugin-rules");

const homeWith = (name: string, ruleFiles: Readonly<Record<string, number>>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const home = `${scratch}/${name}`;

		yield* fs.makeDirectory(`${home}/.gemini/config`, { recursive: true });
		yield* Effect.forEach(Rec.toEntries(ruleFiles), ([file, bytes]) =>
			fs.writeFileString(`${home}/.gemini/${file}`, Str.repeat(bytes)("a")),
		);

		return home;
	});

test("a global rule file one byte past agy's 24,000-byte cut is warned about with its size, and one at the cut is not", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const over = yield* homeWith("over", { "config/AGENTS.md": 24_001, "GEMINI.md": 30_132, "AGENTS.md": 12 });
			const at = yield* homeWith("at", { "config/AGENTS.md": 24_000 });

			expect({ over: yield* ruleFileWarnings(over), at: yield* ruleFileWarnings(at) }).toEqual({
				over: [
					`pi-agy: ${over}/.gemini/GEMINI.md is 30132 bytes; agy truncates rule files past 24000 bytes`,
					`pi-agy: ${over}/.gemini/config/AGENTS.md is 24001 bytes; agy truncates rule files past 24000 bytes`,
				],
				at: [],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a global rule file that is a symlink is measured by the file it points to", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* homeWith("linked", {});
			const target = `${scratch}/dotfiles/AGENTS.md`;

			yield* fs.makeDirectory(`${scratch}/dotfiles`, { recursive: true });
			yield* fs.writeFileString(target, Str.repeat(24_001)("a"));
			yield* fs.symlink(target, `${home}/.gemini/config/AGENTS.md`);

			const warnings = yield* ruleFileWarnings(home);

			expect(warnings).toEqual([
				`pi-agy: ${home}/.gemini/config/AGENTS.md is 24001 bytes; agy truncates rule files past 24000 bytes`,
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
