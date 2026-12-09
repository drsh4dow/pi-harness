import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import { refuseSettingsNotObject, syncSettings } from "./settings.ts";

class AgyError extends Schema.TaggedError<AgyError, { readonly brand: unique symbol }>()("AgyError", {
	args: Schema.Array(Schema.String),
	why: Schema.String,
}) {}

const agyCommand = (args: ReadonlyArray<string>) => ChildProcess.make("agy", args, { stdin: Stream.empty });

const agyFailed = (args: ReadonlyArray<string>) => (why: string, stdout: string) =>
	AgyError.make({ args: ["agy", ...args], why: Str.trim(`${stdout}\n${why}`) });

const agy = (args: ReadonlyArray<string>) => stdoutOf({ command: agyCommand(args), failed: agyFailed(args) });

const UsageStatus = Schema.Struct({ status: Schema.String, error: Schema.optionalKey(Schema.String) });

const usageStatusOf = Schema.decodeEffect(Schema.fromJsonString(UsageStatus));

const usageArgs = ["usage", "--json"];

export const agyUsageJson = <Failure>(failed: (why: string, stdout: string) => Failure) =>
	stdoutOf({ command: agyCommand(usageArgs), failed });

export const agyReady = Effect.flatMap(agyUsageJson(agyFailed(usageArgs)), (stdout) =>
	usageStatusOf(stdout).pipe(
		Effect.mapError(() => AgyError.make({ args: ["agy", ...usageArgs], why: `unreadable answer: ${stdout}` })),
		Effect.filterOrFail(
			({ status }) => status === "SUCCESS",
			({ status, error }) =>
				AgyError.make({ args: ["agy", ...usageArgs], why: `status ${status}: ${error ?? "no error given"}` }),
		),
		Effect.asVoid,
	),
);

const installPlugin = (dir: string) =>
	Effect.asVoid(Effect.andThen(agy(["plugin", "validate", dir, "--strict"]), agy(["plugin", "install", dir])));

interface PluginFile {
	readonly path: string;
	readonly content: string;
}

const stagePlugin = Effect.fn("stagePlugin")(function* (files: ReadonlyArray<PluginFile>) {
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

class GlobalRuleText extends Schema.TaggedError<GlobalRuleText, { readonly brand: unique symbol }>()("GlobalRuleText", {
	files: Schema.Array(Schema.Struct({ path: Schema.String, bytes: Schema.Int })),
}) {}

export const globalRuleTextMessage = ({ files }: GlobalRuleText) => {
	const named = Arr.map(files, ({ path, bytes }) => `${path} (${String(bytes)} bytes)`);

	return `agy loads global rule files into every session: delete or empty ${Arr.join(named, ", ")}`;
};

const fixedRuleFiles = [
	".gemini/AGENTS.md",
	".gemini/GEMINI.md",
	".gemini/config/AGENTS.md",
	".gemini/config/GEMINI.md",
];

const globalRuleFiles = Effect.fn("globalRuleFiles")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const rulesDir = `${home}/.gemini/config/rules`;

	const rules = yield* fs
		.readDirectory(rulesDir)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])));

	const ruleNames = Arr.sort(Arr.filter(rules, Str.endsWith(".md")), Order.String);

	return [
		...Arr.map(fixedRuleFiles, (file) => `${home}/${file}`),
		...Arr.map(ruleNames, (rule) => `${rulesDir}/${rule}`),
	];
});

const ruleText = Effect.fn("ruleText")(function* (path: string) {
	const fs = yield* FileSystem.FileSystem;

	const content = yield* fs
		.readFile(path)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(new Uint8Array())));

	const holdsText = Str.isNonEmpty(Str.trim(new TextDecoder().decode(content)));

	return holdsText ? Option.some({ path, bytes: content.byteLength }) : Option.none();
});

const refuseGlobalRuleText = (home: string) =>
	Effect.flatMap(globalRuleFiles(home), (paths) => Effect.forEach(paths, ruleText)).pipe(
		Effect.map(Arr.getSomes),
		Effect.filterOrFail(Arr.isReadonlyArrayEmpty, (files) => GlobalRuleText.make({ files })),
	);

export const LeafAgent = Schema.Literals(["pi-leaf", "pi-read-only"]);

export type LeafAgent = typeof LeafAgent.Type;

type AgentName = "pi-root" | LeafAgent;

export const agentTools = [
	"read_file",
	"write_file",
	"edit_file",
	"run_command",
	"manage_task",
	"update_steps",
	"ask_question",
	"search_web",
] as const;

interface Agent {
	readonly description: string;
	readonly tools: ReadonlyArray<(typeof agentTools)[number]>;
}

const leafTools = Arr.filter(agentTools, (tool) => tool !== "ask_question");

const agents: Readonly<Record<AgentName, Agent>> = {
	"pi-root": {
		description: "The pi harness root agent, which plans the work and hands bounded tasks to pi workers.",
		tools: agentTools,
	},
	"pi-leaf": {
		description: "The pi harness leaf agent, which carries out one bounded task.",
		tools: leafTools,
	},
	"pi-read-only": {
		description:
			"The pi harness read-only leaf agent, which carries out one bounded task without the write and edit tools.",
		tools: Arr.filter(leafTools, (tool) => tool !== "write_file" && tool !== "edit_file"),
	},
};

const agentFile = (name: string, { description, tools }: Agent): PluginFile => ({
	path: `agents/${name}.md`,
	content: `---
name: ${name}
description: ${description}
mainAgent: true
subagent: false
tools:
${Arr.join(
	Arr.map(tools, (tool) => `  - ${tool}`),
	"\n",
)}
---

The pi harness injects this agent's instructions when the session starts.
`,
});

const encodeJson = Schema.encodeOption(Schema.fromJsonString(Schema.Json));

const json = (value: Schema.Json) => `${Option.getOrThrow(encodeJson(value))}\n`;

export const pluginFiles = ({ hookCommand }: { readonly hookCommand: string }): ReadonlyArray<PluginFile> => {
	const hook = { type: "command", command: hookCommand };
	const onEveryTool = [{ matcher: "*", hooks: [hook] }];

	return [
		{
			path: "plugin.json",
			content: json({
				name: "pi-harness",
				displayName: "pi harness",
				version: "0.1.0",
				description:
					"Runs agy as a pi harness session: the pi-root, pi-leaf and pi-read-only agents and their hooks.",
			}),
		},
		...Arr.map(Rec.toEntries(agents), ([name, agent]) => agentFile(name, agent)),
		{
			path: "hooks.json",
			content: json({ "pi-harness": { SessionStart: [hook], PreToolUse: onEveryTool, PostToolUse: onEveryTool } }),
		},
	];
};

const installedPlugin = Effect.fn("installedPlugin")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const dir = `${home}/.gemini/config/plugins/pi-harness`;
	const entries = yield* fs.readDirectory(dir, { recursive: true });

	const paths = yield* Effect.filter(entries, (path) =>
		Effect.map(fs.stat(`${dir}/${path}`), ({ type }) => type === "File"),
	);

	return yield* Effect.forEach(paths, (path) =>
		Effect.map(fs.readFileString(`${dir}/${path}`), (content): PluginFile => ({ path, content })),
	);
});

const isInstalled = ({ home, files }: { readonly home: string; readonly files: ReadonlyArray<PluginFile> }) =>
	installedPlugin(home).pipe(
		Effect.map(
			(installed) =>
				installed.length === files.length &&
				Arr.every(files, (file) =>
					Arr.some(installed, ({ path, content }) => path === file.path && content === file.content),
				),
		),
		Effect.orElseSucceed(() => false),
	);

const install = ({ home, files }: { readonly home: string; readonly files: ReadonlyArray<PluginFile> }) =>
	Effect.scoped(Effect.flatMap(stagePlugin(files), installPlugin)).pipe(
		Effect.catchTag("AgyError", (error) =>
			Effect.flatMap(isInstalled({ home, files }), (installed) => (installed ? Effect.void : Effect.fail(error))),
		),
	);

export const syncPlugin = Effect.fn("syncPlugin")(function* ({
	binDir,
	home,
}: {
	readonly binDir: string;
	readonly home: string;
}) {
	yield* refuseGlobalRuleText(home);
	yield* refuseSettingsNotObject(home);

	const path = yield* Path.Path;
	const files = pluginFiles({ hookCommand: path.join(path.resolve(binDir), "agy-hook") });

	if (!(yield* isInstalled({ home, files }))) {
		yield* install({ home, files });
	}

	yield* syncSettings(home);
});
