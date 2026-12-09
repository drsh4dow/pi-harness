import { mkdirSync, writeFileSync } from "node:fs";

import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import { cost, labelSpend, treeReader } from "#src/features/cost/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

const tmp = process.env["TMPDIR"] ?? "";
const socket = process.env["HC_TERMINAL_SOCKET"] ?? "";

// A fake herdr-core: keeps every request line and answers each one the way hc does.
const received: Array<string> = [];

const server = Bun.listen({
	unix: socket,
	socket: {
		data: (client, chunk) => {
			received.push(...chunk.toString().trimEnd().split("\n"));
			client.write('{"result":{"address":"t7"}}\n');
		},
	},
});

const within = async (what: string, holds: () => boolean) => {
	const deadline = Date.now() + 10_000;

	while (!holds()) {
		if (Date.now() > deadline) {
			console.log(`timed out waiting for ${what}`);
			process.exit(1);
		}

		await Bun.sleep(20);
	}
};

let folders = 0;

const fresh = () => {
	folders += 1;

	const dir = `${tmp}/sessions/${folders}`;

	mkdirSync(`${dir}/delegates`, { recursive: true });

	return { dir, delegates: `${dir}/delegates` };
};

const usageOf = (usd: number) => ({
	input: 10,
	output: 10,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 20,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: usd },
});

const open = (dir: string) => SessionManager.create("/work", dir);

const reply = (session: SessionManager, usd: number) =>
	session.appendMessage({
		role: "assistant",
		content: [{ type: "text", text: "Done." }],
		api: "anthropic-messages",
		provider: "ultra-a",
		model: "claude-opus-5-5",
		usage: usageOf(usd),
		stopReason: "stop",
		timestamp: 0,
	});

const startDelegate = (parent: SessionManager, child: SessionManager, name: string) =>
	parent.appendCustomEntry("owned-work", {
		type: "delegate-started",
		handle: "delegate-1",
		name,
		child_session_id: child.getSessionId(),
	});

const fileOf = (session: SessionManager) => session.getSessionFile() ?? "";

const run = <Value, Failure>(effect: Effect.Effect<Value, Failure, NodeServices.NodeServices>) =>
	Effect.runPromise(Effect.provide(effect, NodeServices.layer));

const readerOf = (root: string, delegates: string) => treeReader({ root, delegates });

const show = (name: string, value: unknown) => {
	console.log(`# ${name}`);
	console.log(JSON.stringify(value));
};

// 1. The cost extension's wire format to herdr-core, from session_start to session_shutdown.
{
	const handlers = new Map<string, Handler>();

	cost({
		on: (event: string, handler: Handler) => {
			handlers.set(event, handler);
		},
	});

	const { dir, delegates } = fresh();
	const [root, child] = [open(dir), open(delegates)];

	reply(root, 1);
	startDelegate(root, child, "review auth");
	reply(child, 0.5);

	handlers.get("session_start")?.({ type: "session_start" }, { sessionManager: root });
	await within("the first label", () => received.length >= 1);
	reply(root, 0.25);
	await within("the refreshed label", () => received.length >= 2);
	await handlers.get("session_shutdown")?.({ type: "session_shutdown" }, {});

	console.log("# wire");

	for (const line of received) {
		console.log(line);
	}
}

// 2. Reading the session tree's JSONL.
{
	const { dir, delegates } = fresh();
	const [root, child, grandchild] = [open(dir), open(delegates), open(delegates)];

	reply(root, 1.5);
	startDelegate(root, child, "review auth");
	reply(root, 0.25);
	reply(child, 0.5);
	startDelegate(child, grandchild, "scout docs");
	reply(grandchild, 0.125);
	show("own spend around a delegate start", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const [root, first, second, below] = [open(dir), open(delegates), open(delegates), open(delegates)];

	reply(root, 1);
	startDelegate(root, first, "review auth");
	startDelegate(root, second, "write docs");
	reply(first, 0.5);
	startDelegate(first, below, "scout docs");
	reply(below, 0.25);
	reply(second, 0.125);
	show("nested delegates in start order", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const [root, child] = [open(dir), open(delegates)];

	reply(root, 1);
	startDelegate(root, child, "review auth");
	reply(child, 0.5);
	startDelegate(root, child, "review auth");
	child.appendMessage({ role: "user", content: "Also update the docs.", timestamp: 0 });
	reply(child, 0.25);
	show("continued delegate", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const root = open(dir);
	const first = reply(root, 1);

	root.appendCompaction("summary", first, 1000, undefined, false, usageOf(0.5));
	root.branchWithSummary(first, "branch summary", undefined, false, usageOf(0.25));
	show("compaction and branch summary", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const root = open(dir);

	reply(root, 1);
	root.appendUsage("cache_warm", "ultra-a", "claude-opus-5-5", usageOf(0.125));
	show("cache warm", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const root = open(dir);

	reply(root, 1);
	root.appendMessage({
		role: "toolResult",
		toolCallId: "call-1",
		toolName: "web_search",
		content: [{ type: "text", text: "Found." }],
		usage: usageOf(0.25),
		isError: false,
		timestamp: 0,
	});
	show("tool result", await run(readerOf(fileOf(root), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const [source, earlier] = [open(dir), open(delegates)];

	reply(source, 2);
	startDelegate(source, earlier, "earlier work");
	reply(earlier, 1);

	const leaf = reply(source, 3);
	const repliedAt = Date.now();

	await within("the clock to pass the source's last reply", () => Date.now() > repliedAt);

	const fork = SessionManager.open(fileOf(source), dir);

	fork.createBranchedSession(leaf);
	reply(fork, 0.5);
	show("fork", await run(readerOf(fileOf(fork), delegates).read));
}

{
	const { dir, delegates } = fresh();
	const [root, child] = [open(dir), open(delegates)];
	const reader = readerOf(fileOf(root), delegates);

	reply(root, 1);
	startDelegate(root, child, "slow starter");

	const before = await run(reader.read);

	reply(root, 0.5);
	reply(child, 0.25);
	show("second read", [before, await run(reader.read)]);
}

const compactionLine =
	'{"type":"compaction","id":"c1","timestamp":"2999-01-01T00:00:00.000Z","usage":{"cost":{"total":0.5}}}';

{
	const { dir, delegates } = fresh();
	const root = open(dir);
	const reader = readerOf(fileOf(root), delegates);

	reply(root, 1);
	writeFileSync(fileOf(root), compactionLine.slice(0, 40), { flag: "a" });

	const halfway = await run(reader.read);

	writeFileSync(fileOf(root), `${compactionLine.slice(40)}\n`, { flag: "a" });
	show("partial trailing line", [halfway, await run(reader.read)]);
}

{
	const { dir, delegates } = fresh();

	show("missing root file", await run(readerOf(`${dir}/missing.jsonl`, delegates).read));
}

{
	const { dir, delegates } = fresh();
	const root = `${dir}/headless.jsonl`;

	writeFileSync(root, `${compactionLine}\n`);
	show("lines before a session header", await run(readerOf(root, delegates).read));
}

// 3. labelSpend sends nothing outside herdr-core, or for a session without a file.
const inHerdr = (env: Readonly<Record<string, string>>) =>
	Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env)));

{
	const { dir } = fresh();
	const saved = open(dir);
	const sent = received.length;

	reply(saved, 1);
	await run(labelSpend(saved).pipe(inHerdr({ HC_TERMINAL_SOCKET: socket })));
	show("no HC_TERMINAL_ID: lines received", received.length - sent);
}

{
	const sent = received.length;

	await run(
		labelSpend(SessionManager.inMemory("/work")).pipe(inHerdr({ HC_TERMINAL_ID: "t7", HC_TERMINAL_SOCKET: socket })),
	);
	show("in-memory session: lines received", received.length - sent);
}

server.stop(true);
