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

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { agentTools, pluginFiles, ruleFileWarnings } from "./plugin.ts";

const repoRoot = `${import.meta.dirname}/../../..`;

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

const racingAgy = `#!/bin/sh
home="$HOME/.gemini/config/plugins"
printf '%s\\n' "$1 $2" >> "\${0%/*}/../calls"
case "$1 $2" in
"plugin validate") ;;
"plugin install")
	mkdir -p "$home"
	staged=$(mktemp -d "$home/.install-XXXXXX")
	cp -R "$3" "$staged/plugin"
	rm -rf "$home/pi-harness"
	sleep 0.2
	mv -T "$staged/plugin" "$home/pi-harness" 2>/dev/null || {
		echo "rename $staged/plugin $home/pi-harness: file exists" >&2
		exit 1
	}
	rm -rf "$staged"
	;;
*) exit 2 ;;
esac
`;

const syncScript = (count: number) => `
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import { syncPlugin } from "#src/client/agy/index.ts";

const sync = syncPlugin({ binDir: "/pi/agent/bin", home: Bun.env.HOME ?? "" }).pipe(
	Effect.as("ok"),
	Effect.catchTag("AgyError", ({ why }) => Effect.succeed(why)),
);
const results = await Effect.runPromise(
	Effect.all(Array.from({ length: ${String(count)} }, () => sync), { concurrency: "unbounded" }).pipe(Effect.provide(NodeServices.layer)),
);
console.log(results.join("\\n"));
`;

const syncWorld = (name: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const world = `${scratch}/${name}`;

		yield* fs.makeDirectory(`${world}/bin`, { recursive: true });
		yield* fs.makeDirectory(`${world}/home`);
		yield* fs.writeFileString(`${world}/bin/agy`, racingAgy, { mode: 0o755 });

		return world;
	});

const syncsIn = (world: string, count: number) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.writeFileString(`${world}/calls`, "");

		const run = Bun.spawn(["bun", "--no-env-file", "-e", syncScript(count)], {
			cwd: repoRoot,
			env: { PATH: `${world}/bin:${Bun.env["PATH"] ?? ""}`, HOME: `${world}/home` },
			stdout: "pipe",
		});

		const results = yield* Effect.promise(() => new Response(run.stdout).text());
		const calls = yield* fs.readFileString(`${world}/calls`);

		return {
			results: Str.split(Str.trimEnd(results), "\n"),
			installs: Arr.filter(Str.split(calls, "\n"), (call) => call === "plugin install").length,
		};
	});

const installedIn = (world: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const plugin = `${world}/home/.gemini/config/plugins/pi-harness`;
		const entries = yield* fs.readDirectory(plugin, { recursive: true });

		const paths = yield* Effect.filter(Arr.sort(entries, Order.String), (path) =>
			Effect.map(fs.stat(`${plugin}/${path}`), ({ type }) => type === "File"),
		);

		return yield* Effect.forEach(paths, (path) =>
			Effect.map(fs.readFileString(`${plugin}/${path}`), (content) => ({ path, content })),
		);
	});

const shipped = Arr.sortWith(pluginFiles({ hookCommand: "/pi/agent/bin/agy-hook" }), ({ path }) => path, Order.String);

test("eight syncs racing into one HOME all succeed and leave the shipped plugin, and a later sync installs nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = yield* syncWorld("racing");

			const racing = yield* syncsIn(world, 8);
			const installed = yield* installedIn(world);
			const later = yield* syncsIn(world, 1);

			expect({ racing, installed, later }).toEqual({
				racing: { results: Arr.replicate("ok", 8), installs: 8 },
				installed: shipped,
				later: { results: ["ok"], installs: 0 },
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a sync over a stale install, one with an extra file or an old hooks.json, installs the shipped plugin", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* syncWorld("stale");
			const plugin = `${world}/home/.gemini/config/plugins/pi-harness`;

			yield* fs.makeDirectory(`${plugin}/agents`, { recursive: true });
			yield* Effect.forEach(shipped, ({ path, content }) => fs.writeFileString(`${plugin}/${path}`, content));
			yield* fs.writeFileString(`${plugin}/agents/pi-old.md`, "old\n");

			const extra = yield* syncsIn(world, 1);

			yield* fs.writeFileString(`${plugin}/hooks.json`, "{}\n");

			const changed = yield* syncsIn(world, 1);

			expect({ extra, changed, installed: yield* installedIn(world) }).toEqual({
				extra: { results: ["ok"], installs: 1 },
				changed: { results: ["ok"], installs: 1 },
				installed: shipped,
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
