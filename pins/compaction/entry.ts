import { mkdirSync, writeFileSync } from "node:fs";

import type { Api, AssistantMessage, Context, Model, Usage } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import {
	DEFAULT_COMPACTION_SETTINGS,
	type SessionBeforeCompactEvent,
	SessionManager,
	type SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";

import { agyRootProvider } from "#src/client/agy/index.ts";
import { compaction } from "#src/features/compaction/index.ts";
import { entryKind } from "#src/features/state-folder/index.ts";

const tmp = process.env["TMPDIR"] ?? "";
const sessionDir = `${tmp}/sessions`;
const sessionId = "pin-session";
const task = "Fix the parser.";

const leafEnv = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf", PI_OWNED_WORK_SLICE: "parser" };
const ownerEnv = { ...leafEnv, PI_OWNED_WORK_ROLE: "owner" };

const usage = (cost: number): Usage => ({
	input: 1000,
	output: 100,
	cacheRead: 10,
	cacheWrite: 1,
	totalTokens: 1111,
	cost: { input: cost / 2, output: cost / 2, cacheRead: 0, cacheWrite: 0, total: cost },
});

const reply = (text: string, cost = 0.25): AssistantMessage => ({
	role: "assistant",
	content: [{ type: "text", text }],
	api: "anthropic-messages",
	provider: "anthropic",
	model: "claude-opus-5-5",
	usage: usage(cost),
	stopReason: "stop",
	timestamp: 0,
});

type Answer = () => Promise<AssistantMessage>;

const answer =
	(message: AssistantMessage): Answer =>
	() =>
		Promise.resolve(message);

const sessionWithTask = () => {
	const session = SessionManager.inMemory("/work");

	session.appendMessage({ role: "user", content: task, timestamp: 0 });

	return session;
};

const eventFor = ({
	session,
	reason,
	previousSummary,
}: {
	readonly session: SessionManager;
	readonly reason: SessionBeforeCompactEvent["reason"];
	readonly previousSummary?: string;
}): SessionBeforeCompactEvent => {
	const firstKeptEntryId = session.appendMessage({ role: "user", content: "Carry on.", timestamp: 0 });
	const preparation = {
		firstKeptEntryId,
		messagesToSummarize: [{ role: "user" as const, content: "Read src/a.ts and edit src/b.ts.", timestamp: 0 }],
		turnPrefixMessages: [],
		isSplitTurn: false,
		tokensBefore: 90_000,
		fileOps: {
			read: new Set(["src/a.ts", "src/b.ts"]),
			edited: new Set(["src/b.ts"]),
			written: new Set(["src/c.ts"]),
		},
		settings: DEFAULT_COMPACTION_SETTINGS,
	};

	return {
		type: "session_before_compact",
		preparation: previousSummary === undefined ? preparation : { ...preparation, previousSummary },
		branchEntries: session.getBranch(),
		reason,
		willRetry: reason === "overflow",
		signal: new AbortController().signal,
	};
};

const skillCommand = (path: string): SlashCommandInfo => ({
	name: `skill:${path}`,
	source: "skill",
	sourceInfo: { path, source: "local", scope: "user", origin: "top-level" },
});

type Handler = Parameters<Parameters<ReturnType<typeof compaction>>[0]["on"]>[1];

interface Case {
	readonly name: string;
	readonly env: Readonly<Record<string, string>>;
	readonly event: SessionBeforeCompactEvent;
	readonly answers: ReadonlyArray<Answer>;
	readonly provider?: string;
	readonly skills?: ReadonlyArray<string>;
}

const runCase = async ({ name, env, event, answers, provider = "anthropic", skills = [] }: Case) => {
	const handlers: Array<Handler> = [];
	const prompts: Array<unknown> = [];
	const notices: Array<unknown> = [];

	compaction(env)({
		on: (_event, handler) => {
			handlers.push(handler);
		},
		getCommands: () => skills.map(skillCommand),
	});

	const streamSimple = (model: Model<Api>, context: Context, options?: { readonly cacheRetention?: string }) => {
		prompts.push({
			model: `${model.provider}/${model.id}`,
			systemPrompt: context.systemPrompt,
			messages: context.messages.map((message) => ({ role: message.role, content: message.content })),
			cacheRetention: options?.cacheRetention,
		});

		const next = answers[prompts.length - 1];

		return { result: () => next?.() ?? Promise.reject(new Error("the pin gave no answer for this call")) };
	};

	const ctx = {
		model: { ...getBuiltinModel("anthropic", "claude-opus-5-5"), provider },
		sessionManager: { getSessionId: () => sessionId, getSessionDir: () => sessionDir },
		modelRegistry: { streamSimple },
		ui: {
			notify: (message: string, type?: string) => {
				notices.push({ message, type });
			},
		},
	};

	const results: Array<unknown> = [];

	for (const handler of handlers) {
		results.push(await handler(event, ctx));
	}

	const keptId = event.preparation.firstKeptEntryId;
	const keepsEventEntry = JSON.stringify(results).includes(`"firstKeptEntryId":"${keptId}"`);

	return { name, handlers: handlers.length, results, keepsEventEntry, prompts, notices };
};

const rootWithState = () => {
	const session = sessionWithTask();
	const folder = `${tmp}/work`;

	mkdirSync(folder, { recursive: true });
	writeFileSync(`${folder}/STATE.md`, "# Goal\nShip the parser.\n");
	session.appendCustomEntry(entryKind, { folder });

	return eventFor({ session, reason: "threshold" });
};

const leafWithGuide = () => {
	const path = `${tmp}/skills/parser/SKILL.md`;
	const text = "---\nname: parser\ndescription: The parser guide.\n---\n\nRead the grammar before you edit it.\n";
	const session = sessionWithTask();

	mkdirSync(`${tmp}/skills/parser`, { recursive: true });
	writeFileSync(path, text);
	session.appendMessage({
		role: "toolResult",
		toolCallId: "call",
		toolName: "read",
		content: [{ type: "text", text }],
		isError: false,
		timestamp: 0,
	});

	return { event: eventFor({ session, reason: "overflow" }), skills: [path] };
};

const ownerWithSteps = () => {
	mkdirSync(sessionDir, { recursive: true });
	writeFileSync(`${sessionDir}/${sessionId}.steps.md`, "## Steps\n- [x] 1. Name the criteria.\n- [ ] 2. Trace it.");

	return eventFor({ session: sessionWithTask(), reason: "manual" });
};

const leaf = leafWithGuide();

const cases: ReadonlyArray<Case> = [
	{
		name: "root with a state folder",
		env: {},
		event: rootWithState(),
		answers: [answer(reply("Narrative."))],
	},
	{
		name: "root without a state folder",
		env: {},
		event: eventFor({ session: sessionWithTask(), reason: "threshold", previousSummary: "Pi's own summary." }),
		answers: [answer(reply("Narrative."))],
	},
	{
		name: "delegate carrying its task and a guide it read",
		env: leafEnv,
		event: leaf.event,
		skills: leaf.skills,
		answers: [answer(reply("  Narrative with spaces.  \n"))],
	},
	{
		name: "owner with a steps file",
		env: ownerEnv,
		event: ownerWithSteps(),
		answers: [answer(reply("Narrative."))],
	},
	{
		name: "model call throws, narrative carried",
		env: leafEnv,
		event: eventFor({ session: sessionWithTask(), reason: "threshold", previousSummary: "Prior narrative." }),
		answers: [() => Promise.reject(new Error("connection reset"))],
	},
	{
		name: "reply over the cap retries",
		env: leafEnv,
		event: eventFor({ session: sessionWithTask(), reason: "threshold" }),
		answers: [answer(reply("x".repeat(12_001), 0.5)), answer(reply("Short narrative.", 0.125))],
	},
	{
		name: "agy root, manual",
		env: {},
		event: eventFor({ session: sessionWithTask(), reason: "manual" }),
		provider: agyRootProvider,
		answers: [answer(reply("Narrative."))],
	},
	{
		name: "agy root, threshold",
		env: {},
		event: eventFor({ session: sessionWithTask(), reason: "threshold" }),
		provider: agyRootProvider,
		answers: [answer(reply("Narrative."))],
	},
];

for (const one of cases) {
	console.log(JSON.stringify(await runCase(one), undefined, 2));
}
