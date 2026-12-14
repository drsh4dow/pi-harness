import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";

import type { Run } from "#devtools/driver/index.ts";
import { readLines, runFolderOf } from "#src/features/agy/agy.fixture.ts";

const forgetful = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const readline = require("node:readline");
if (process.argv[2] === "usage") {
	console.log(JSON.stringify({ status: "SUCCESS", command: { data: { groups: [] } } }));
	process.exit(0);
}
if (process.argv[2] !== "acp") process.exit(1);
const choice = (id, value) => ({
	id, name: id, category: id, type: "select", currentValue: value, options: [{ value, name: value }],
});
const configOptions = [choice("model", "gemini-4-neon"), choice("thought_level", "high")];
configOptions[1].options.push({ value: "medium", name: "medium" });
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
readline.createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params } = JSON.parse(line);
	if (id === undefined) return;
	const reply = (result) => send({ id, result });
	if (method === "initialize") return reply({
		protocolVersion: params.protocolVersion, agentCapabilities: { loadSession: true, promptCapabilities: { embeddedContext: true } },
	});
	if (method === "session/new") return reply({ sessionId: "session-" + process.pid, configOptions });
	if (method === "session/close") return reply({});
	fs.appendFileSync(__dirname + "/requests.jsonl", JSON.stringify({ method, prompt: params.prompt, configId: params.configId, value: params.value }) + "\n");
	if (method === "session/set_config_option") {
		configOptions.find((option) => option.id === params.configId).currentValue = params.value;
		return reply({ configOptions });
	}
	if (method === "session/load") return send({ id, error: { code: -32002, message: "Resource not found" } });
	if (method !== "session/prompt") return send({ id, error: { code: -32601, message: "Method not found" } });
	const content = { type: "text", text: "output ".repeat(4500) + "Which colour?" };
	const update = { sessionUpdate: "agent_message_chunk", content };
	send({ method: "session/update", params: { sessionId: params.sessionId, update } });
	return reply({ stopReason: "end_turn" });
});
`;

export const installFakeAgy = (run: Run) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		fs.writeFileString(`${runFolderOf(run)}/bin/agy`, forgetful, { mode: 0o755 }),
	);

const Block = Schema.Union([
	Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
	Schema.Struct({ type: Schema.Literal("resource"), resource: Schema.Struct({ text: Schema.String }) }),
]);

const Request = Schema.Struct({
	method: Schema.String,
	prompt: Block.pipe(Schema.Array, Schema.optionalKey),
	configId: Schema.optionalKey(Schema.String),
	value: Schema.optionalKey(Schema.String),
});

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Request));

export const requestsOf = (run: Run) =>
	Effect.flatMap(readLines(`${runFolderOf(run)}/bin/requests.jsonl`), (lines) =>
		Effect.forEach(lines, (line) => decode(line)),
	);
