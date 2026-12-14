import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { syncFile } from "./sync-file.ts";

export const WorkerAgent = Schema.Literals(["pi-worker", "pi-read-only"]);

export type WorkerAgent = typeof WorkerAgent.Type;

type AgyAgent = "pi-root" | WorkerAgent;

const rootTools = [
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
	readonly tools: ReadonlyArray<(typeof rootTools)[number]>;
}

const workerTools = Arr.filter(rootTools, (tool) => tool !== "ask_question");

const agents: Readonly<Record<AgyAgent, Agent>> = {
	"pi-root": {
		description: "The primary agent in pi.",
		tools: rootTools,
	},
	"pi-worker": {
		description: "A pi worker on a delegated task.",
		tools: workerTools,
	},
	"pi-read-only": {
		description: "A pi worker without the write and edit tools.",
		tools: Arr.filter(workerTools, (tool) => tool !== "write_file" && tool !== "edit_file"),
	},
};

interface PluginFile {
	readonly path: string;
	readonly content: string;
}

const agentFile = (name: AgyAgent, { description, tools }: Agent): PluginFile => ({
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

const hook = { type: "command", command: "agy-hook" };

export const pluginFiles: ReadonlyArray<PluginFile> = [
	{
		path: "plugin.json",
		content: json({
			name: "pi-harness",
			displayName: "pi harness",
			version: "0.1.0",
			description: "The pi-root, pi-worker and pi-read-only agents and their hooks.",
		}),
	},
	...Arr.map(Rec.toEntries(agents), ([name, agent]) => agentFile(name, agent)),
	{
		path: "hooks.json",
		content: json({
			"pi-harness": {
				SessionStart: [hook],
				PreToolUse: [{ matcher: "run_command|edit_file|write_file", hooks: [hook] }],
				PostToolUse: [{ matcher: "read_file|run_command", hooks: [hook] }],
			},
		}),
	},
];

export const syncPlugin = Effect.fn("syncPlugin")(function* ({ geminiDir }: { readonly geminiDir: string }) {
	const dir = `${geminiDir}/config/plugins/pi-harness`;

	yield* Effect.forEach(pluginFiles, ({ path, content }) => syncFile({ path: `${dir}/${path}`, text: content }));
});
