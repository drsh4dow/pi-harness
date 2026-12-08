import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Rec from "effect/Record";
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

const UsageStatus = Schema.Struct({ status: Schema.String, error: Schema.optionalKey(Schema.String) });

const usageStatusOf = Schema.decodeEffect(Schema.fromJsonString(UsageStatus));

const usageArgs = ["usage", "--json"];

export const agyReady = Effect.flatMap(agy(usageArgs), (stdout) =>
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

const ruleFileByteLimit = 24_000;

const globalRuleFiles = [
	".gemini/AGENTS.md",
	".gemini/GEMINI.md",
	".gemini/config/AGENTS.md",
	".gemini/config/GEMINI.md",
];

export const ruleFileWarnings = Effect.fn("ruleFileWarnings")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;

	const sized = yield* Effect.forEach(globalRuleFiles, (file) => {
		const path = `${home}/${file}`;

		return Effect.option(Effect.map(fs.stat(path), ({ size }) => ({ path, bytes: Number(size) })));
	});

	const oversized = Arr.filter(Arr.getSomes(sized), ({ bytes }) => bytes > ruleFileByteLimit);

	return Arr.map(
		oversized,
		({ path, bytes }) =>
			`pi-agy: ${path} is ${String(bytes)} bytes; agy truncates rule files past ${String(ruleFileByteLimit)} bytes`,
	);
});

export type AgentName = "pi-root" | "pi-leaf";

export const agentTools = [
	"read_file",
	"write_file",
	"edit_file",
	"run_command",
	"manage_task",
	"update_steps",
	"ask_question",
	"search_web",
	"schedule",
] as const;

const descriptions: Readonly<Record<AgentName, string>> = {
	"pi-root": "The pi harness root agent, which plans the work and hands bounded tasks to pi workers.",
	"pi-leaf": "The pi harness leaf agent, which carries out one bounded task.",
};

const tools = Arr.join(
	Arr.map(agentTools, (tool) => `  - ${tool}`),
	"\n",
);

const agentFile = (name: string, description: string): PluginFile => ({
	path: `agents/${name}.md`,
	content: `---
name: ${name}
description: ${description}
mainAgent: true
subagent: false
tools:
${tools}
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
				description: "Runs agy as a pi harness session: the pi-root and pi-leaf agents and their hooks.",
			}),
		},
		...Arr.map(Rec.toEntries(descriptions), ([name, description]) => agentFile(name, description)),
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
	const files = pluginFiles({ hookCommand: `${binDir}/agy-hook` });

	if (!(yield* isInstalled({ home, files }))) {
		yield* install({ home, files });
	}

	const warnings = yield* ruleFileWarnings(home);

	yield* Effect.forEach(warnings, (warning) => Console.error(warning));
});
