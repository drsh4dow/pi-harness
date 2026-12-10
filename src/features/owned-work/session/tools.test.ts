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
import { Gh } from "#src/client/github/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { type ChildRole, Self } from "#src/features/owned-work/child.ts";
import { Ledger } from "#src/features/owned-work/ledger/index.ts";
import { modelTable } from "#src/features/owned-work/models.ts";
import { type Handle, StartRequest, WorkRef } from "#src/features/owned-work/work.ts";
import { Tools } from "./tools.ts";

const runtime = piHost(
	Layer.mergeAll(
		Layer.provideMerge(briefSourcesLayer, NodeServices.layer),
		Layer.mock(Ledger)({}),
		Layer.mock(Gh)({}),
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
	),
);

const toolsOf = (self: Self) => {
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
		{ getSessionDir: () => "/d", getSessionId: () => "self" },
	);

	return tools;
};

const levelRows = [
	{
		name: "the root",
		self: Self.Root({ role: "root", level: 1 }),
		expect: { roles: ["owner", "leaf"], delegateLines: true, lastLevelLine: false, ownerLine: true },
	},
	{
		name: "a level-2 owner, told its delegates cannot delegate,",
		self: Self.Delegate({ role: "owner", level: 2, slice: "s" }),
		expect: { roles: ["leaf"], delegateLines: true, lastLevelLine: true, ownerLine: false },
	},
	{
		name: "an owner at the last level, told its delegates cannot delegate,",
		self: Self.Delegate({ role: "owner", level: 3, slice: "s" }),
		expect: { roles: ["leaf"], delegateLines: true, lastLevelLine: true, ownerLine: false },
	},
	{
		name: "a level-2 leaf",
		self: Self.Delegate({ role: "leaf", level: 2, slice: "s" }),
		expect: { roles: undefined, delegateLines: false, lastLevelLine: false, ownerLine: false },
	},
	{
		name: "a level-4 leaf",
		self: Self.Delegate({ role: "leaf", level: 4, slice: "s" }),
		expect: { roles: undefined, delegateLines: false, lastLevelLine: false, ownerLine: false },
	},
];

const RoleParam = Schema.Struct({ enum: Schema.Array(Schema.String) });

const RoleEnum = Schema.Struct({ properties: Schema.Struct({ role: RoleParam }) });

const decodeRoleEnum = Schema.decodeUnknownOption(RoleEnum);

const startableRoles = (tools: ReturnType<typeof toolsOf>) =>
	Arr.findFirst(tools, ({ name }) => name === "delegate").pipe(
		Option.flatMap(({ parameters }) => decodeRoleEnum(parameters)),
		Option.map(({ properties }) => properties.role.enum),
		Option.getOrUndefined,
	);

const startsOf = ({ expect: { roles } }: (typeof levelRows)[number]): string =>
	roles === undefined ? "no delegates" : Arr.join(roles, " or ");

const guidelinesOf = (tools: ReturnType<typeof toolsOf>): Array<string> =>
	Arr.flatMap(tools, ({ promptGuidelines }) => promptGuidelines ?? []);

test.each(Arr.map(levelRows, (row) => ({ ...row, starts: startsOf(row) })))(
	"$name starts $starts, and always gets the rest of the tools",
	(row) => {
		const tools = toolsOf(row.self);
		const names = Arr.map(tools, ({ name }) => name);
		const guidelines = guidelinesOf(tools);

		expect({
			rest: Arr.filter(names, (name) => name !== "delegate"),
			roles: startableRoles(tools),
			delegateLines: Arr.some(guidelines, Str.includes("Every edit or write of another file")),
			lastLevelLine: Arr.some(guidelines, Str.includes("cannot start delegates of their own")),
			ownerLine: Arr.some(guidelines, Str.includes("one owner per slice")),
		}).toEqual({ rest: ["serve", "watch", "group", "cancel", "wait"], ...row.expect });
	},
);

const ownSession = Option.some({ dir: "/d", id: "self" });

const delegate = Tools.delegate(runtime, ["owner", "leaf"], { dir: "/d" }, modelTable, ownSession);

const validated = (tool: Pick<ToolDefinition, "name" | "description" | "parameters">, args: JsonObject) => () => {
	validateToolArguments(tool, { type: "toolCall", id: "c", name: tool.name, arguments: args });
};

test("pi refuses a delegate name or message of only spaces, tabs and newlines, and passes them with a word", () => {
	expect(validated(delegate, { name: "review", message: " \n\t " })).toThrow();
	expect(validated(delegate, { name: " ", message: "Review it." })).toThrow();
	expect(validated(delegate, { name: "review", message: "\n Review it. " })).not.toThrow();
});

test("pi refuses a delegate role other than owner or leaf", () => {
	expect(validated(delegate, { name: "review", message: "Review it.", role: "delegate" })).toThrow();
	expect(validated(delegate, { name: "review", message: "Review it.", role: "root" })).toThrow();
	expect(validated(delegate, { name: "review", message: "Review it.", role: "owner" })).not.toThrow();
	expect(validated(delegate, { name: "review", message: "Review it.", role: "leaf" })).not.toThrow();
});

test("pi refuses an owner from an owner's delegate tool", () => {
	const owners = Tools.delegate(runtime, ["leaf"], { dir: "/d" }, modelTable, ownSession);

	expect(validated(owners, { name: "review", message: "Review it.", role: "owner" })).toThrow();
	expect(validated(owners, { name: "review", message: "Review it.", role: "leaf" })).not.toThrow();
});

const RoleDescription = Schema.Struct({
	properties: Schema.Struct({ role: Schema.Struct({ description: Schema.String }) }),
});

const decodeRoleDescription = Schema.decodeUnknownOption(RoleDescription);

const roleDescriptionOf = (roles: ReadonlyArray<ChildRole>) => {
	const { parameters } = Tools.delegate(runtime, roles, { dir: "/d" }, modelTable, ownSession);

	return decodeRoleDescription(parameters).pipe(
		Option.map(({ properties }) => properties.role.description),
		Option.getOrUndefined,
	);
};

test("an owner's role parameter describes only the leaf role, and the root's both", () => {
	expect(roleDescriptionOf(["leaf"])).not.toContain("`owner`");
	expect(roleDescriptionOf(["leaf"])).toContain("`leaf` for one bounded task");
	expect(roleDescriptionOf(["owner", "leaf"])).toContain("`owner` for a slice");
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
		}),
		Layer.mock(Gh)({}),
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

const stillRunning = [
	{ type: "text" as const, text: "watch-1 still run. Call wait again, or end your turn and each result wakes you." },
];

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

		expect(content).toEqual(stillRunning);
	}).pipe(Effect.runPromise);
});

test("a wait returns once the human queues a message, with the jobs still running", () => {
	const queued = { message: false };
	const reply = waitStopped(noAbort, () => queued.message);
	const message = "A message from the human is queued. If it does not follow this reply, end your turn to receive it.";

	queued.message = true;

	return Effect.gen(function* () {
		const content = yield* contentOf(reply);

		expect(content).toEqual([
			{ type: "text", text: "watch-1 still run, and each result wakes you once you end your turn." },
			{ type: "text", text: message },
		]);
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
