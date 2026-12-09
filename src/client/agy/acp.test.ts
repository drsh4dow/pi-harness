import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import { AcpClient } from "pi-antigravity-acp/src/client.ts";
import { resultLines } from "pi-antigravity-acp/src/render.ts";
import type { ToolView } from "pi-antigravity-acp/src/session.ts";
import { type ToolDetails, toolResult } from "pi-antigravity-acp/src/tool.ts";

import { scratchFolder } from "#devtools/testing/index.ts";
import { linesOf } from "#src/primitives/text.ts";

const unpainted = { fg: (_color: string, text: string) => text, bold: (text: string) => text };

const edit: ToolDetails = {
	kind: "edit",
	title: "Edit notes.md",
	status: "completed",
	declined: false,
	diffs: [{ path: "notes.md", oldText: "alpha\nbeta\ngamma\n", newText: "alpha\nBETA\ngamma\ndelta\n" }],
	output: "",
};

const keys = { keyText: (action: string) => (action === "app.tools.expand" ? "ctrl+o" : action) };

const collapsedView = { expanded: false, isPartial: false };

const expandedView = { expanded: true, isPartial: false };

test("an edit row of up to 8 lines shows its header and each numbered diff line, collapsed or expanded", () => {
	const unchanged = resultLines(
		{ ...edit, diffs: [{ path: "same.md", oldText: "alpha\n", newText: "alpha\n" }] },
		collapsedView,
		unpainted,
		keys,
	);

	expect({
		collapsed: resultLines(edit, collapsedView, unpainted, keys),
		expanded: resultLines(edit, expandedView, unpainted, keys),
		unchanged,
	}).toEqual({
		collapsed: ["notes.md +2 -1", " 1 alpha", "-2 beta", "+2 BETA", " 3 gamma", "+4 delta"],
		expanded: ["notes.md +2 -1", " 1 alpha", "-2 beta", "+2 BETA", " 3 gamma", "+4 delta"],
		unchanged: ["same.md +0 -0"],
	});
});

test("an edit row paints its diff with the theme Pi hands the renderer", () => {
	const tagged = { fg: (color: string, text: string) => `<${color}>${text}`, bold: (text: string) => text };

	expect(resultLines(edit, expandedView, tagged, keys)).toEqual([
		"<muted>notes.md <toolDiffAdded>+2 <toolDiffRemoved>-1",
		"<toolDiffContext> 1 alpha",
		"<toolDiffRemoved>-2 beta",
		"<toolDiffAdded>+2 BETA",
		"<toolDiffContext> 3 gamma",
		"<toolDiffAdded>+4 delta",
	]);
});

test("a collapsed multi-hunk edit row shows its first 8 lines and how many more ctrl+o expands", () => {
	const before = Arr.join(
		Arr.makeBy(20, (index) => `line ${index + 1}\n`),
		"",
	);

	const after = Function.pipe(before, Str.replace("line 2\n", "LINE 2\n"), Str.replace("line 19\n", "LINE 19\n"));
	const hunks: ToolDetails = { ...edit, diffs: [{ path: "long.md", oldText: before, newText: after }] };

	expect({
		collapsed: resultLines(hunks, collapsedView, unpainted, keys),
		expanded: resultLines(hunks, expandedView, unpainted, keys),
	}).toEqual({
		collapsed: [
			"long.md +2 -2",
			"  1 line 1",
			"- 2 line 2",
			"+ 2 LINE 2",
			"  3 line 3",
			"  4 line 4",
			"  5 line 5",
			"  6 line 6",
			"… (8 more lines, ctrl+o to expand)",
		],
		expanded: [
			"long.md +2 -2",
			"  1 line 1",
			"- 2 line 2",
			"+ 2 LINE 2",
			"  3 line 3",
			"  4 line 4",
			"  5 line 5",
			"  6 line 6",
			"    ...",
			" 15 line 15",
			" 16 line 16",
			" 17 line 17",
			" 18 line 18",
			"-19 line 19",
			"+19 LINE 19",
			" 20 line 20",
		],
	});
});

test("a collapsed shell row shows its last 8 output lines, and any other row its first 8", () => {
	const lines = Arr.makeBy(12, (index) => `line ${index + 1}`);
	const output: ToolDetails = { ...edit, diffs: [], output: Arr.join(lines, "\n") };

	expect({
		execute: resultLines({ ...output, kind: "execute" }, collapsedView, unpainted, keys),
		read: resultLines({ ...output, kind: "read" }, collapsedView, unpainted, keys),
	}).toEqual({
		execute: ["… (4 earlier lines, ctrl+o to expand)", ...Arr.drop(lines, 4)],
		read: [...Arr.take(lines, 8), "… (4 more lines, ctrl+o to expand)"],
	});
});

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

const scratch = scratchFolder("agy-root-patch");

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
	if (runs === 1) throw new Error("empty the rule file, then retry");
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
					refused: { acpError: true, message: "empty the rule file, then retry" },
					notices: [["empty the rule file, then retry", "error"]],
					spawnedOnRefusal: false,
					runs: 3,
					afterShutdown: { acpError: true, message: "Antigravity connection closed." },
				},
				calls: ["acp --from-hook FROM_HOOK=1"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));
