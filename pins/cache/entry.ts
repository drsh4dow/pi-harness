import type { AssistantMessage, SystemMessage } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { cache } from "#src/features/cache/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

const minute = 60_000;

const start = Date.parse("2026-01-01T09:00:00Z");

interface Call {
	readonly at: number;
	readonly input: number;
	readonly cacheRead: number;
	readonly model?: string;
}

const hit = { input: 1000, cacheRead: 99_000 };
const full = { input: 100_000, cacheRead: 0 };

const replyOf = ({ at, input, cacheRead, model = "claude-opus-5-5" }: Call): AssistantMessage => ({
	role: "assistant",
	content: [{ type: "text", text: "Done." }],
	api: "anthropic-messages",
	provider: "ultra-a",
	model,
	usage: {
		input,
		output: 100,
		cacheRead,
		cacheWrite: 0,
		totalTokens: input + cacheRead + 100,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	},
	stopReason: "stop",
	timestamp: at,
});

const world = () => {
	const session = SessionManager.inMemory("/work");
	const handlers = new Map<string, Handler>();

	cache({
		on: (event: string, handler: Handler) => {
			handlers.set(event, handler);
		},
		appendEntry: (customType, data) => {
			session.appendCustomEntry(customType, data);
		},
	});

	const fire = (event: string, fields: object, ctx: object) => handlers.get(event)?.({ type: event, ...fields }, ctx);

	const send = (prompt: string, tools: ReadonlyArray<string>) =>
		fire(
			"before_provider_request",
			{ payload: { tools: tools.map((name) => ({ name, description: `Run ${name}.`, input_schema: {} })) } },
			{ getSystemPrompt: () => prompt },
		);

	const reply = (call: Call) => {
		const message = replyOf(call);

		fire("message_end", { message }, { sessionManager: session });

		return session.appendMessage(message);
	};

	const system = (change: Partial<SystemMessage>) =>
		session.appendMessage({ role: "system", content: "", timestamp: start, ...change });

	const custom = () =>
		session.getEntries().flatMap((entry) => (entry.type === "custom" ? [[entry.customType, entry.data]] : []));

	return { session, send, reply, system, custom };
};

type World = ReturnType<typeof world>;

const scenes: ReadonlyArray<readonly [string, (world: World) => void]> = [
	[
		"Idle",
		({ reply }) => {
			reply({ at: start, ...hit });
			reply({ at: start + 6 * minute, ...full });
		},
	],
	[
		"ModelChanged",
		({ reply }) => {
			reply({ at: start, ...hit });
			reply({ at: start + minute, ...full, model: "claude-haiku-5-5" });
		},
	],
	[
		"PromptChanged by a system message",
		({ reply, system }) => {
			reply({ at: start, ...hit });
			system({ sections: { preamble: "You are a reviewer." } });
			reply({ at: start + minute, ...full });
		},
	],
	[
		"PromptChanged by a hook",
		({ send, reply }) => {
			send("You are a coding assistant.", ["read", "bash"]);
			reply({ at: start, ...hit });
			send("You are a reviewer.", ["read", "bash"]);
			reply({ at: start + minute, ...full });
		},
	],
	[
		"ToolsChanged by a system message",
		({ reply, system }) => {
			reply({ at: start, ...hit });
			system({ toolsAdded: [{ name: "bash", description: "Run a command.", parameters: Type.Object({}) }] });
			reply({ at: start + minute, ...full });
		},
	],
	[
		"ToolsChanged by payload tools",
		({ send, reply }) => {
			send("You are a coding assistant.", ["read", "bash"]);
			reply({ at: start, ...hit });
			send("You are a coding assistant.", ["bash"]);
			reply({ at: start + minute, ...full });
		},
	],
	[
		"Compacted",
		({ session, reply }) => {
			const first = reply({ at: start, ...hit });

			session.appendCompaction("summary", first, 100_000);
			reply({ at: start + minute, input: 60_000, cacheRead: 0 });
		},
	],
	[
		"no cause",
		({ reply }) => {
			reply({ at: start, input: 1000, cacheRead: 59_000 });
			reply({ at: start + minute, ...full });
		},
	],
	[
		"below threshold",
		({ reply }) => {
			reply({ at: start, ...hit });
			reply({ at: start + 6 * minute, input: 49_999, cacheRead: 50_001 });
		},
	],
];

for (const [name, play] of scenes) {
	const scene = world();

	play(scene);
	console.log(`${name}\t${JSON.stringify(scene.custom())}`);
}
