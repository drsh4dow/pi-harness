import { mkdirSync, writeFileSync } from "node:fs";

import {
	SessionManager,
	type SessionShutdownEvent,
	type SessionStartEvent,
	type SessionTreeEvent,
	type ToolCallEvent,
	type ToolExecutionEndEvent,
	type ToolResultEvent,
	type ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";
import * as Option from "effect/Option";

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

interface Session {
	readonly sessionManager: SessionManager;
}

interface Handlers {
	session_start: (event: SessionStartEvent, ctx: Session) => Promise<void>;
	session_tree: (event: SessionTreeEvent, ctx: Session) => Promise<void>;
	tool_call: (event: ToolCallEvent) => Promise<void>;
	tool_result: (event: ToolResultEvent) => Promise<ToolResultEventResult | undefined>;
	tool_execution_end: (event: Pick<ToolExecutionEndEvent, "toolCallId">) => void;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

type HandlerOf = <Name extends keyof Handlers>(event: Name) => Handlers[Name];

const start: SessionStartEvent = { type: "session_start", reason: "startup" };

const featureFor = () => {
	const entries: Array<unknown> = [];
	const handlers: Partial<Handlers> = {};

	requests.length = 0;

	stateFolder({ HOME: home, HC_TERMINAL_SOCKET: socket, HC_TERMINAL_ID: "t1" })({
		appendEntry: (customType, data) => {
			entries.push({ customType, data });
		},
		on: <Name extends keyof Handlers>(event: Name, handler: Handlers[Name]) => {
			handlers[event] = handler;
		},
	});

	const handlerOf: HandlerOf = (event) => Option.getOrThrow(Option.fromUndefinedOr(handlers[event]));

	return { handlerOf, entries };
};

const writeState = async (handlerOf: HandlerOf, { work, text }: { readonly work: string; readonly text: string }) => {
	const folder = `${stateRoot}/${work}`;
	const input = { path: `${folder}/STATE.md`, content: text };
	const call: ToolCallEvent = { type: "tool_call", toolCallId: work, toolName: "write", input };

	await handlerOf("tool_call")(call);
	mkdirSync(folder, { recursive: true });
	writeFileSync(input.path, text);

	return handlerOf("tool_result")({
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
	const { handlerOf, entries } = featureFor();

	await handlerOf("session_start")(start, { sessionManager: SessionManager.inMemory() });

	const result = await writeState(handlerOf, { work: "alpha", text: `# alpha\n\n${sections}` });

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
	const { handlerOf, entries } = featureFor();
	const result = await writeState(handlerOf, { work: "beta", text: brokenText });

	return { name: "a write that breaks the rules", entries, requests: [...requests], result };
};

const restoreAndShutdown = async () => {
	const { handlerOf, entries } = featureFor();
	const session = SessionManager.inMemory();

	session.appendCustomEntry(entryKind, { folder: `${stateRoot}/gamma` });
	await handlerOf("session_start")(start, { sessionManager: session });
	await handlerOf("session_shutdown")({ type: "session_shutdown", reason: "quit" });

	return { name: "restore from a branch with an entry, then shutdown", entries, requests: [...requests] };
};

for (const run of [validWrite, brokenWrite, restoreAndShutdown]) {
	console.log(JSON.stringify(await run(), undefined, 2));
}

server.stop(true);
