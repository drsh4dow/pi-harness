import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import { AcpClient } from "pi-antigravity-acp/src/client.ts";
import type { ToolView } from "pi-antigravity-acp/src/session.ts";
import { toolResult } from "pi-antigravity-acp/src/tool.ts";

import { scratchFolder } from "#devtools/testing/index.ts";
import { linesOf } from "#src/primitives/text.ts";

test("a model reads the first 2,000 chars of an agy tool's output and a line with its full length, and the row renders up to 20,000", () => {
	const full = Arr.join(
		Arr.makeBy(3000, (index) => `line ${index}`),
		"\n",
	);

	const tool: ToolView = {
		id: "t1",
		kind: "execute",
		title: "seq",
		paths: [],
		status: "completed",
		content: [{ type: "content", content: { type: "text", text: full } }],
		rawOutput: undefined,
		terminalOutput: "",
		decision: "allowed",
		settled: true,
	};

	const { content, details } = toolResult(tool, "done");

	expect({ model: Arr.map(content, ({ text }) => text), rendered: details.output }).toEqual({
		model: [`${Str.takeLeft(full, 2000)}\n[output cut to its first 2000 of ${full.length} chars]`],
		rendered: `${Str.takeLeft(full, 20_000)}\n[output cut to its first 20000 of ${full.length} chars]`,
	});
});

const scratch = scratchFolder("agy-acp-patch");

type Wire = Parameters<typeof AcpClient.connect>[0];

type Frame = Wire extends { readonly readable: ReadableStream<infer Message> } ? Message : never;

const Request = Schema.Struct({ id: Schema.Finite });

const Initialize = Schema.Struct({
	id: Schema.Finite,
	params: Schema.Struct({ protocolVersion: Schema.Finite, clientCapabilities: Schema.Unknown }),
});

const Refused = Schema.Struct({ error: Schema.Struct({ code: Schema.Finite }) });

const methodNotFound = -32_601;

test("Pi offers agy no file or terminal capability, and refuses its request to run a command or write a file", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const toAgent = new TransformStream<Frame, Frame>();
			const toPi = new TransformStream<Frame, Frame>();
			const fromPi = toAgent.readable.getReader();
			const agent = toPi.writable.getWriter();

			const received = Effect.map(
				Effect.promise(() => fromPi.read()),
				({ value }) => value,
			);

			const answer = (frame: Frame) => Effect.promise(() => agent.write(frame));

			const connecting = AcpClient.connect(
				{ readable: toPi.readable, writable: toAgent.writable },
				{ name: "pi", title: "Pi", version: "0" },
				{
					askPermission: (_tool, [first]) => Promise.resolve(first),
					elicit: () => Promise.resolve({ action: "cancel" }),
					changed: Function.constVoid,
				},
			);

			const hello = yield* Effect.flatMap(received, Schema.decodeUnknownEffect(Initialize));

			yield* answer({ jsonrpc: "2.0", id: hello.id, result: { protocolVersion: hello.params.protocolVersion } });

			const client = yield* Effect.promise(() => connecting);
			const opening = client.newSession({ cwd: scratch });
			const opened = yield* Effect.flatMap(received, Schema.decodeUnknownEffect(Request));

			yield* answer({ jsonrpc: "2.0", id: opened.id, result: { sessionId: "s1" } });
			yield* Effect.promise(() => opening);

			const marker = `${scratch}/written-by-agy`;

			yield* answer({
				jsonrpc: "2.0",
				id: 1,
				method: "terminal/create",
				params: { sessionId: "s1", command: "touch", args: [marker] },
			});

			const terminal = yield* Effect.flatMap(received, Schema.decodeUnknownEffect(Refused));

			yield* answer({
				jsonrpc: "2.0",
				id: 2,
				method: "fs/write_text_file",
				params: { sessionId: "s1", path: marker, content: "x" },
			});

			const write = yield* Effect.flatMap(received, Schema.decodeUnknownEffect(Refused));

			client.close();

			expect({
				offered: hello.params.clientCapabilities,
				terminal: terminal.error.code,
				write: write.error.code,
				written: yield* fs.exists(marker),
			}).toEqual({
				offered: { elicitation: { form: {}, url: {} }, plan: {} },
				terminal: methodNotFound,
				write: methodNotFound,
				written: false,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const repoRoot = `${import.meta.dirname}/../../..`;

const fakeAgy = `#!/bin/sh
printf '%s\\n' "$* FROM_HOOK=$FROM_HOOK" >> "\${0%/*}/../calls"
exit 1
`;

const connectScript = `
import { Antigravity } from "pi-antigravity-acp/src/antigravity.ts";
import { AcpError } from "pi-antigravity-acp/src/client.ts";

const notices = [];
let runs = 0;
let release;

const hook = async ({ command }) => {
	runs += 1;
	if (runs === 1) throw new Error("agy is signed out, then retry");
	if (runs === 3) await new Promise((resolve) => (release = resolve));
	return { command, args: ["acp", "--from-hook"], env: { ...process.env, FROM_HOOK: "1" } };
};

const pi = { getFlag: () => undefined, getActiveTools: () => [], setActiveTools() {}, registerProvider() {} };
const link = new Antigravity(pi, "/nonexistent/catalog.json", hook);
const attempt = () =>
	link.connected().then(
		() => "connected",
		(error) => ({ acpError: error instanceof AcpError, message: error.message }),
	);

link.sessionStarted({ hasUI: false, cwd: process.cwd(), ui: { notify: (...notice) => notices.push(notice) } });

const refused = await attempt();
const spawnedOnRefusal = await Bun.file(process.cwd() + "/calls").exists();

await Promise.all([attempt(), attempt()]);

const pending = attempt();
link.shutdown();
release();
const afterShutdown = await pending;
console.log(JSON.stringify({ refused, notices, spawnedOnRefusal, runs, afterShutdown }));
`;

test("a launch hook that rejects is a notice and an AcpError with its message and spawns no agy, and the next attempts share one new hook run and one agy on its args and env, and a hook run that ends after shutdown starts no agy", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = `${scratch}/connect`;

			yield* fs.makeDirectory(`${world}/bin`, { recursive: true });
			yield* fs.writeFileString(`${world}/bin/agy`, fakeAgy, { mode: 0o755 });
			yield* fs.symlink(`${repoRoot}/node_modules`, `${world}/node_modules`);

			const run = Bun.spawn(["bun", "--no-env-file", "-e", connectScript], {
				cwd: world,
				env: { PATH: `${world}/bin:${Bun.env["PATH"] ?? ""}`, HOME: world },
				stdout: "pipe",
			});

			const printed = yield* Effect.promise(() => new Response(run.stdout).text());
			const calls = yield* fs.readFileString(`${world}/calls`);

			expect({
				printed: yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(printed),
				calls: linesOf(calls),
			}).toEqual({
				printed: {
					refused: { acpError: true, message: "agy is signed out, then retry" },
					notices: [["agy is signed out, then retry", "error"]],
					spawnedOnRefusal: false,
					runs: 3,
					afterShutdown: { acpError: true, message: "Antigravity connection closed." },
				},
				calls: ["acp --from-hook FROM_HOOK=1"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const seedScript = `
import { registerAcp } from "#src/client/agy/index.ts";

const providers = [];
const pi = new Proxy({}, { get: (_, name) => (name === "registerProvider" ? (provider) => providers.push(provider) : () => undefined) });

registerAcp({ pi, worker: false, hook: async (agent) => ({ ...agent, env: {} }) });
const levelsOf = (map = {}) => Object.keys(map).filter((level) => map[level] !== null);
console.log(JSON.stringify(providers.map(({ id, getModels }) => ({ id, models: getModels().map(({ id, thinkingLevelMap }) => ({ id, levels: levelsOf(thinkingLevelMap) })) }))));
`;

test("before agy has taught pi a catalog, registerAcp offers the antigravity provider with gemini-4-neon at low, medium, high and xhigh", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const agentDir = `${scratch}/seed/agent`;

			yield* fs.makeDirectory(agentDir, { recursive: true });

			const run = Bun.spawn(["bun", "--no-env-file", "-e", seedScript], {
				cwd: repoRoot,
				env: { PATH: Bun.env["PATH"] ?? "", HOME: `${scratch}/seed`, PI_CODING_AGENT_DIR: agentDir },
				stdout: "pipe",
			});

			const printed = yield* Effect.promise(() => new Response(run.stdout).text());

			const providers = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(printed);

			expect(providers).toEqual([
				{
					id: "antigravity",
					models: [
						{ id: "default", levels: [] },
						{ id: "gemini-4-neon", levels: ["low", "medium", "high", "xhigh"] },
					],
				},
			]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));
