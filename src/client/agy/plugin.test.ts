import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Rec from "effect/Record";
import * as Regex from "effect/RegExp";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { agentTools, pluginFiles } from "./plugin.ts";

const repoRoot = `${import.meta.dirname}/../../..`;

const hookCommand = "/pi/agent/bin/agy-hook";

const files = pluginFiles({ hookCommand });

const contentOf = (path: string) =>
	Arr.findFirst(files, (file) => file.path === path).pipe(Option.map((file) => file.content));

const parsed = Schema.decodeOption(Schema.fromJsonString(Schema.Json));

const manifestFields = Schema.decodeOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)));

const manifest = (content: string) =>
	Option.map(manifestFields(content), (fields) => ({ name: fields["name"], fields: Rec.keys(fields) }));

test("the plugin is its manifest, the three agents and the hooks, with nothing copied in", () => {
	expect(Arr.map(files, ({ path }) => path)).toEqual([
		"plugin.json",
		"agents/pi-root.md",
		"agents/pi-leaf.md",
		"agents/pi-read-only.md",
		"hooks.json",
	]);
	expect(Option.flatMap(contentOf("plugin.json"), manifest)).toEqual(
		Option.some({ name: "pi-harness", fields: ["name", "displayName", "version", "description"] }),
	);
});

const readOnlyTools: Arr.NonEmptyReadonlyArray<string> = [
	"read_file",
	"run_command",
	"manage_task",
	"update_steps",
	"ask_question",
	"search_web",
	"schedule",
];

const agentRows: ReadonlyArray<{ name: string; holds: string; tools: Arr.NonEmptyReadonlyArray<string> }> = [
	{ name: "pi-root", holds: "the shared tools", tools: agentTools },
	{ name: "pi-leaf", holds: "the shared tools", tools: agentTools },
	{ name: "pi-read-only", holds: "the shared tools without write_file and edit_file", tools: readOnlyTools },
];

test.each(agentRows)("$name is a main agent, never a subagent, with exactly $holds", ({ name, tools: listed }) => {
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
	expect(Str.split(Str.trimEnd(tools), "\n")).toEqual(Arr.map(listed, (tool) => `  - ${tool}`));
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
import { globalRuleTextMessage, settingsNotObjectMessage, syncPlugin } from "#src/client/agy/index.ts";

const sync = syncPlugin({ binDir: "/pi/agent/bin", home: Bun.env.HOME ?? "" }).pipe(
	Effect.as("ok"),
	Effect.catchTags({
		AgyError: ({ why }) => Effect.succeed(why),
		GlobalRuleText: (error) => Effect.succeed(globalRuleTextMessage(error)),
		SettingsNotObject: (error) => Effect.succeed(settingsNotObjectMessage(error)),
	}),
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

type RuleFile = { readonly text: string } | { readonly linkTo: string };

const homeHolding = (world: string, ruleFiles: Readonly<Record<string, RuleFile>>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const gemini = `${world}/home/.gemini`;

		yield* fs.makeDirectory(`${gemini}/config/rules`, { recursive: true });
		yield* Effect.forEach(Rec.toEntries(ruleFiles), ([file, rule]) =>
			"text" in rule
				? fs.writeFileString(`${gemini}/${file}`, rule.text)
				: fs.symlink(rule.linkTo, `${gemini}/${file}`),
		);

		return `${world}/home`;
	});

test("a sync under global rule files that hold text names each with its bytes and installs nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* syncWorld("rule-text");
			const dotfile = `${world}/dotfiles/AGENTS.md`;

			yield* fs.makeDirectory(`${world}/dotfiles`);
			yield* fs.writeFileString(dotfile, "Answer in French.\n");

			const home = yield* homeHolding(world, {
				"AGENTS.md": { text: "a" },
				"GEMINI.md": { text: "\n  rule\n" },
				"config/AGENTS.md": { linkTo: dotfile },
				"config/GEMINI.md": { text: "Be terse." },
				"config/rules/b.md": { text: "b rule" },
				"config/rules/a.md": { text: "\n" },
				"config/rules/notes.txt": { text: "not a rule file" },
			});

			const named = [
				`${home}/.gemini/AGENTS.md (1 bytes)`,
				`${home}/.gemini/GEMINI.md (8 bytes)`,
				`${home}/.gemini/config/AGENTS.md (18 bytes)`,
				`${home}/.gemini/config/GEMINI.md (9 bytes)`,
				`${home}/.gemini/config/rules/b.md (6 bytes)`,
			];

			const got = yield* syncsIn(world, 1);

			expect(got).toEqual({
				results: [`agy loads global rule files into every session: delete or empty ${Arr.join(named, ", ")}`],
				installs: 0,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a sync under global rule files that are empty, blank, missing, linked to /dev/null or dangling installs the plugin", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = yield* syncWorld("rule-blank");

			yield* homeHolding(world, {
				"AGENTS.md": { text: "" },
				"GEMINI.md": { text: " \n\t\n" },
				"config/AGENTS.md": { linkTo: "/dev/null" },
				"config/rules/gone.md": { linkTo: `${world}/nowhere.md` },
				"config/rules/blank.md": { text: "\n" },
			});

			const got = yield* syncsIn(world, 1);

			expect(got).toEqual({ results: ["ok"], installs: 1 });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const settingsIn = (world: string) => `${world}/home/.gemini/antigravity-cli/settings.json`;

test("a sync sets the harness keys in agy's settings file, and a later sync leaves the file as it is", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* syncWorld("settings");

			const first = yield* syncsIn(world, 1);
			const written = yield* fs.readFileString(settingsIn(world));
			const { ino, mtime } = yield* fs.stat(settingsIn(world));
			const later = yield* syncsIn(world, 1);
			const after = yield* fs.stat(settingsIn(world));

			expect({ first, written, later, ino: after.ino, mtime: after.mtime }).toEqual({
				first: { results: ["ok"], installs: 1 },
				written: '{\n  "toolPermission": "always-proceed"\n}\n',
				later: { results: ["ok"], installs: 0 },
				ino,
				mtime,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("a sync under a settings file that holds no JSON object names the file, leaves it as it was and installs nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* syncWorld("settings-broken");

			yield* fs.makeDirectory(`${world}/home/.gemini/antigravity-cli`, { recursive: true });
			yield* fs.writeFileString(settingsIn(world), "[]\n");

			const got = yield* syncsIn(world, 1);

			const file = Regex.escape(settingsIn(world));

			const refusal: unknown = expect.stringMatching(
				new RegExp(
					`^agy's settings file does not hold a JSON object \\(.+\\), so pi cannot set its keys in it: fix or delete ${file}$`,
					"u",
				),
			);

			expect({ got, left: yield* fs.readFileString(settingsIn(world)) }).toMatchObject({
				got: {
					results: [refusal],
					installs: 0,
				},
				left: "[]\n",
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));
