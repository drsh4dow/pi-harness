import { afterAll, expect, test } from "bun:test";

import { type JsonObject, validateToolArguments } from "@earendil-works/pi-ai";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Self } from "#src/features/owned-work/child.ts";
import { Ledger } from "#src/features/owned-work/ledger/index.ts";
import { type Handle, StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { Tools } from "./tools.ts";

const runtime = piHost(
	Layer.mergeAll(
		Layer.provideMerge(briefSourcesLayer, NodeServices.layer),
		Layer.mock(Ledger)({}),
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
	),
);

const toolsOf = (self: Self, readOnly = false) => {
	const tools: Array<Pick<ToolDefinition, "name" | "description" | "parameters" | "promptGuidelines" | "execute">> =
		[];

	Tools.register(
		{
			registerTool: (tool) => {
				tools.push(tool);
			},
		},
		runtime,
		self,
		{ dir: "/d" },
		readOnly,
	);

	return tools;
};

const worker = (level: 2 | 3) => Self.Delegate({ role: "worker", level, slice: "s" });

test.each([
	{ level: 2, readOnly: false, delegate: true },
	{ level: 2, readOnly: true, delegate: false },
	{ level: 3, readOnly: false, delegate: false },
	{ level: 3, readOnly: true, delegate: false },
] as const)("level $level, readOnly=$readOnly: job tools stay, delegate=$delegate", ({ level, readOnly, delegate }) => {
	const names = Arr.map(toolsOf(worker(level), readOnly), ({ name }) => name);

	expect(names).toEqual(["serve", "watch", "group", "cancel", "wait", ...(delegate ? ["delegate"] : [])]);
});

const delegate = Tools.delegate(runtime, { dir: "/d" });

const validated = (tool: Pick<ToolDefinition, "name" | "description" | "parameters">, args: JsonObject) => () => {
	validateToolArguments(tool, { type: "toolCall", id: "c", name: tool.name, arguments: args });
};

test("pi refuses a delegate name or message of only spaces, tabs and newlines, and passes them with a word", () => {
	expect(validated(delegate, { name: "review", message: " \n\t " })).toThrow();
	expect(validated(delegate, { name: " ", message: "Review it." })).toThrow();
	expect(validated(delegate, { name: "review", message: "\n Review it. " })).not.toThrow();
});

test.each(["role", "design", "goal", "state", "reviews"])("Pi refuses a retired %s field", (key) => {
	expect(validated(delegate, { name: "review", message: "Review it.", model: "opus", [key]: "old" })).toThrow();
});

test("Pi accepts a separate thinking level and refuses unknown levels", () => {
	const assignment = { name: "review", message: "Review it.", model: "opus" };

	expect(validated(delegate, { ...assignment, thinking: "medium" })).not.toThrow();
	expect(validated(delegate, { ...assignment, thinking: "unknown" })).toThrow();
});

const rootTools = toolsOf(Self.Root({ role: "root", level: 1 }));

const toolNamed = (wanted: string) => Option.getOrThrow(Arr.findFirst(rootTools, ({ name }) => name === wanted));

test("pi passes a root's continuation that names only continues and message", () => {
	expect(
		validated(toolNamed("delegate"), { continues: "delegate-1", message: "Also update the docs." }),
	).not.toThrow();
});

test.each([
	{ tool: "group", args: { of: [{ ref: "delegate-1" }] } },
	{ tool: "serve", args: { command: "bun run dev" } },
	{ tool: "watch", args: { command: "bun test" } },
])("pi refuses a $tool call with no name or a blank one, and passes one with a name", ({ tool, args }) => {
	expect(validated(toolNamed(tool), args)).toThrow();
	expect(validated(toolNamed(tool), { ...args, name: " " })).toThrow();
	expect(validated(toolNamed(tool), { ...args, name: "review auth" })).not.toThrow();
});

const commandsStarted: Array<string> = [];

const watchLogs: Array<string> = [];

const startedHandle: Handle = {
	ref: WorkRef("watch-1"),
	kind: "watch",
	terminal: Option.none(),
	group: Option.none(),
	ready: Option.none(),
};

const commandRuntime = piHost(
	Layer.mergeAll(
		Layer.provideMerge(briefSourcesLayer, NodeServices.layer),
		Layer.mock(Ledger)({
			start: (request) =>
				Effect.sync(() => {
					commandsStarted.push(StartRequest.$is("Delegate")(request) ? "a delegate" : request.command);

					if (StartRequest.$is("Watch")(request)) {
						watchLogs.push(request.log);
					}

					return startedHandle;
				}),
			wait: (_scope, stop) => Effect.as(stop, { results: [], running: [WorkRef("watch-1")] }),
			waitEnded: () => Effect.void,
		}),
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
	),
);

const commandPlace = { dir: `${Bun.env["TMPDIR"] ?? "/tmp"}/owned-work-tools-commands-${String(process.pid)}` };

const Warned = Schema.Struct({ warning: Schema.optionalKey(Schema.String) });

const noAbort = new AbortController().signal;

const caller = { cwd: "/caller" };

const started = {
	serve: (call: { name: string; command: string }) =>
		Tools.serve(commandRuntime).execute("call", call, noAbort, undefined, caller),
	watch: (call: { name: string; command: string }) =>
		Tools.watch(commandRuntime, commandPlace).execute("call", call, noAbort, undefined, caller),
};

const warningOf = (tool: keyof typeof started, command: string) =>
	Effect.promise(() => started[tool]({ name: "check", command })).pipe(
		Effect.flatMap(({ details }) => Schema.decodeUnknownEffect(Warned)(details)),
		Effect.map(({ warning }) => ({ started: commandsStarted.splice(0), warning })),
	);

test.each([
	{ tool: "serve", command: "bun run dev > dev.log 2>&1", hiddenIn: "dev.log" },
	{ tool: "watch", command: "bun run check > /tmp/check.log 2>&1; echo exit=$?", hiddenIn: "/tmp/check.log" },
] as const)(
	"a $tool of `$command` starts, and its result warns that its stdout goes to $hiddenIn",
	({ tool, command, hiddenIn }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { started: commands, warning } = yield* warningOf(tool, command);

				expect(commands).toEqual([command]);
				expect(warning).toContain(hiddenIn);
			}),
		),
);

test("a watch of `bun test 2>&1` starts with no warning", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { started: commands, warning } = yield* warningOf("watch", "bun test 2>&1");

			expect(commands).toEqual(["bun test 2>&1"]);
			expect(warning).toBeUndefined();
		}),
	));

const waitStopped = (signal: AbortSignal, queued: () => boolean) =>
	Tools.wait(commandRuntime).execute("call", {}, signal, undefined, { hasPendingMessages: queued });

const stillRunning = { type: "text" as const, text: "watch-1 still run. End your turn and each result wakes you." };

const contentOf = (reply: ReturnType<typeof waitStopped>) =>
	Effect.map(
		Effect.promise(() => reply),
		({ content }) => content,
	);

test("a wait returns when the human presses Escape, with the jobs still running", () => {
	const escape = new AbortController();
	const reply = waitStopped(escape.signal, () => false);

	escape.abort();

	return Effect.gen(function* () {
		const content = yield* contentOf(reply);

		expect(content).toEqual([stillRunning]);
	}).pipe(Effect.runPromise);
});

test("a wait returns once the human queues a message, with the jobs still running", () => {
	const queued = { message: false };
	const reply = waitStopped(noAbort, () => queued.message);
	const message = "A message from the human is queued. If it does not follow this reply, end your turn to receive it.";

	queued.message = true;

	return Effect.gen(function* () {
		const content = yield* contentOf(reply);

		expect(content).toEqual([stillRunning, { type: "text", text: message }]);
	}).pipe(Effect.runPromise);
});

const folderMode = (folder: string) =>
	Effect.map(
		Effect.promise(() =>
			piHost(NodeServices.layer).run(
				FileSystem.FileSystem.pipe(
					Effect.flatMap((fs) => fs.stat(folder)),
					Effect.orDie,
				),
			),
		),
		({ mode }) => Str.takeRight(mode.toString(8), 3),
	);

test("a watch keeps its log beside the delegate sessions, in a folder only its owner can read", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			watchLogs.splice(0);

			yield* Effect.promise(() => started.watch({ name: "check", command: "bun test" }));

			const logs = watchLogs.splice(0);

			commandsStarted.splice(0);

			expect({
				inDelegatesFolder: Arr.map(logs, Str.startsWith(`${commandPlace.dir}/`)),
				isLog: Arr.map(logs, Str.endsWith(".log")),
				mode: yield* folderMode(commandPlace.dir),
			}).toEqual({ inDelegatesFolder: [true], isLog: [true], mode: "700" });
		}),
	));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${commandPlace.dir}`.quiet())));
