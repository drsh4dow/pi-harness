import { mkdirSync, writeFileSync } from "node:fs";

import { SessionManager, type ToolCallEvent } from "@earendil-works/pi-coding-agent";

import { entryKind, stateFolder } from "#src/features/state-folder/index.ts";

const home = process.env["HOME"] ?? "";
const tmp = process.env["TMPDIR"] ?? "";
const socket = `${tmp}/hc.sock`;
const stateRoot = `${home}/.local/state/pi-agent/pi`;

const sections =
	"## Destination\n\n## Standing instructions\n\n## Waiting on you\n\n## Decisions in force\n\n## Steps\n\n## Status\n\n";

const requests: Array<string> = [];

const server = Bun.listen({
	unix: socket,
	socket: {
		data: (client, chunk) => {
			requests.push(chunk.toString().trimEnd());
			client.write('{"result":{"address":"t1"}}\n');
		},
	},
});

type Feature = ReturnType<ReturnType<typeof stateFolder>>;

const featureFor = () => {
	const entries: Array<unknown> = [];

	requests.length = 0;

	const feature = stateFolder({ HOME: home, HC_TERMINAL_SOCKET: socket, HC_TERMINAL_ID: "t1" })({
		appendEntry: (customType, data) => {
			entries.push({ customType, data });
		},
	});

	return { feature, entries };
};

const writeState = async (feature: Feature, { work, text }: { readonly work: string; readonly text: string }) => {
	const folder = `${stateRoot}/${work}`;
	const input = { path: `${folder}/STATE.md`, content: text };
	const call: ToolCallEvent = { type: "tool_call", toolCallId: work, toolName: "write", input };

	await feature.toolCall(call);
	mkdirSync(folder, { recursive: true });
	writeFileSync(input.path, text);

	return feature.toolResult({
		type: "tool_result",
		toolCallId: work,
		toolName: "write",
		input,
		content: [{ type: "text", text: "ok" }],
		isError: false,
		details: undefined,
	});
};

const validWrite = async () => {
	const { feature, entries } = featureFor();

	await feature.restore({ sessionManager: SessionManager.inMemory() });

	const result = await writeState(feature, { work: "alpha", text: `# alpha\n\n${sections}` });

	return {
		name: "restore on an empty session, then a valid write",
		entries,
		requests: [...requests],
		result: result ?? "left as it was",
	};
};

const brokenText = `# beta\n\n${sections.replace("## Status\n\n", "")}`
	.replace("## Waiting on you\n", "## Waiting on you\n- **Merge PR 3.** I wait.\n- Rotate the key.\n")
	.concat(`## 2026-11-13 session\n${"x".repeat(24_000)}\n`);

const brokenWrite = async () => {
	const { feature, entries } = featureFor();
	const result = await writeState(feature, { work: "beta", text: brokenText });

	return { name: "a write that breaks the rules", entries, requests: [...requests], result };
};

const restoreAndShutdown = async () => {
	const { feature, entries } = featureFor();
	const session = SessionManager.inMemory();

	session.appendCustomEntry(entryKind, { folder: `${stateRoot}/gamma` });
	await feature.restore({ sessionManager: session });
	await feature.shutdown();

	return { name: "restore from a branch with an entry, then shutdown", entries, requests: [...requests] };
};

for (const run of [validWrite, brokenWrite, restoreAndShutdown]) {
	console.log(JSON.stringify(await run(), undefined, 2));
}

server.stop(true);
