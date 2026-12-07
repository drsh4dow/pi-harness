import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import {
	type AgentName,
	agentTools,
	installPlugin,
	oversizedRuleFiles,
	type PluginFile,
	ruleFileByteLimit,
	stagePlugin,
} from "#src/client/agy/index.ts";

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

export const ruleFileWarnings = (home: string) =>
	Effect.map(
		oversizedRuleFiles(home),
		Arr.map(
			({ path, bytes }) =>
				`pi-agy: ${path} is ${String(bytes)} bytes; agy truncates rule files past ${String(ruleFileByteLimit)} bytes`,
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

	yield* Effect.scoped(Effect.flatMap(stagePlugin(files), installPlugin));

	const warnings = yield* ruleFileWarnings(home);

	yield* Effect.forEach(warnings, (warning) => Console.error(warning));
});
