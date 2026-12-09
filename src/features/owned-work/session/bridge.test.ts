import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type { SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { Gh } from "#src/client/github/index.ts";
import { piCliLayer, piHost, piSessionsLayer, request } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Hc, HcNotice, type RunSpec, Slices, TerminalAddress, TerminalEnd } from "#src/client/terminals/index.ts";
import { Self } from "#src/features/owned-work/child.ts";
import { Host, Ledger, ledgerLayer } from "#src/features/owned-work/ledger/index.ts";
import type { Settled } from "#src/features/owned-work/work.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { Bridge } from "./bridge.ts";
import { ownedWorkWith } from "./session.ts";
import { Tools } from "./tools.ts";

const scratch = scratchFolder("owned-work-bridge");

const root = Self.Root({ role: "root", level: 1 });

const luna = getBuiltinModel("openai", "gpt-6-luna");

const sessionFolder = "/";

interface Outside {
	readonly specs: Array<RunSpec>;
	readonly woken: Array<Settled>;
	readonly notices: Queue.Queue<HcNotice>;
	readonly human: { queuedMessage: boolean; asked: number };
}

const brokenCommand = "hc breaks on this";

const servicesOf = ({ specs, woken, notices }: Outside) => {
	const outside = Layer.mergeAll(
		Layer.mock(Hc)({
			run: (spec) =>
				Arr.some(spec.argv, Str.includes(brokenCommand))
					? Effect.die(new Error("hc broke"))
					: Effect.sync(() => {
							specs.push(spec);

							return TerminalAddress(`t${String(specs.length)}`);
						}),
			read: () => Effect.succeed("tail"),
			kill: () => Effect.void,
			label: () => Effect.void,
			notices: Stream.fromQueue(notices),
		}),
		Layer.succeed(Host, {
			wake: (results) =>
				Effect.sync(() => {
					woken.push(...results);
				}),
			append: () => Effect.void,
		}),
		Layer.mock(Slices)({ wrap: (spec) => spec, stop: () => Effect.void }),
		Layer.mock(Gh)({}),
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
		piSessionsLayer,
		piCliLayer(["/entrypoint.ts"]),
		briefSourcesLayer,
	);

	const ledger = ledgerLayer({
		self: root,
		passEnv: { HOME: scratch, PATH: Bun.env["PATH"] ?? "/bin" },
		allowPublish: false,
		firstRef: 1,
		handover: Option.none(),
	});

	return Layer.provideMerge(ledger, Layer.provideMerge(outside, NodeServices.layer));
};

interface Asking {
	readonly tool: string;
	readonly params: Schema.Json;
	readonly cwd?: string;
}

const encodeAsking = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));

const replyWith = <Details>(details: Schema.Decoder<Details>) =>
	Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ isError: Schema.Boolean, details })));

const sentTo =
	(path: string) =>
	<Details>(line: string, details: Schema.Decoder<Details>) =>
		Effect.flatMap(request({ path, line }), replyWith(details));

const bridges = { opened: 0 };

const freshPath = () => `${scratch}/${String((bridges.opened += 1))}/pi.sock`;

const bridged = (path: string, servicesFor = servicesOf) =>
	Effect.gen(function* () {
		const world: Outside = {
			specs: [],
			woken: [],
			notices: yield* Queue.unbounded<HcNotice>(),
			human: { queuedMessage: false, asked: 0 },
		};

		const host = piHost(servicesFor(world));
		const session = { getSessionDir: () => scratch, getSessionId: () => "root" };
		const tools = Tools.register({ registerTool: Function.constVoid }, host, root, { dir: scratch }, session);

		const ctx = {
			cwd: sessionFolder,
			model: luna,
			modelRegistry: {
				getAll: () => [luna],
				getApiKeyForProvider: () => Promise.resolve("key"),
				hasConfiguredAuth: () => true,
			},
			sessionManager: { getBranch: () => [] },
			hasPendingMessages: () => {
				world.human.asked += 1;

				return world.human.queuedMessage;
			},
		};

		const sent = sentTo(path);

		yield* Effect.acquireRelease(Bridge.opened({ host, path, ctx, tools }), () =>
			Effect.promise(() => host.dispose()),
		);

		return {
			...world,
			sent,
			asked: <Details>(asking: Asking, details: Schema.Decoder<Details>) =>
				Effect.flatMap(encodeAsking({ ...asking }), (line) => sent(line, details)),
			ledger: <Value>(use: (ledger: (typeof Ledger)["Service"]) => Effect.Effect<Value>) =>
				Effect.promise(() => host.run(Effect.flatMap(Ledger, use))),
		};
	});

const run = <Value, Failure>(body: Effect.Effect<Value, Failure, NodeServices.NodeServices | Scope.Scope>) =>
	Effect.runPromise(body.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

const watch = { name: "unit tests", command: "bun test" };

const exited = (terminal: string) =>
	HcNotice.Ended({
		terminal: TerminalAddress(terminal),
		end: TerminalEnd.Exited({ code: Option.some(0), signal: Option.none() }),
	});

const Refusal = Schema.Struct({ error: Schema.String });

test("a line that is no request, a tool the bridge lacks and params the tool's own schema refuses each get an error reply, and nothing starts", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());

			const replies = yield* Effect.all([
				bridge.sent("ls", Refusal),
				bridge.asked({ tool: "fly", params: {} }, Refusal),
				bridge.asked({ tool: "watch", params: { name: "unit tests" } }, Refusal),
				bridge.asked({ tool: "watch", params: { ...watch, name: " " } }, Refusal),
				bridge.asked({ tool: "wait", params: { timeout: 0 } }, Refusal),
				bridge.asked({ tool: "cancel", params: { of: [{ ref: "watch-9" }] } }, Refusal),
			]);

			expect({
				refused: Arr.map(replies, ({ isError }) => isError),
				errors: Arr.map(replies, ({ details }) => details.error),
				started: bridge.specs,
			}).toEqual({
				refused: [true, true, true, true, true, true],
				errors: ["BadRequest", "BadRequest", "BadParams", "BadParams", "BadParams", "UnknownRef"],
				started: [],
			});
		}),
	));

test("a tool that dies gets an error reply, and the bridge still answers the next call", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());
			const died = yield* bridge.asked({ tool: "watch", params: { ...watch, command: brokenCommand } }, Refusal);
			const after = yield* bridge.asked({ tool: "ls", params: {} }, Schema.Json);

			expect({ died: [died.isError, died.details.error], after: after.isError }).toEqual({
				died: [true, "Defect"],
				after: false,
			});
		}),
	));

test("a bridge whose host's services die as they start fails to open with that defect", () =>
	run(
		Effect.gen(function* () {
			const noUserManager = new Error("no user manager");

			const dying = (world: Outside) =>
				Layer.merge(servicesOf(world), Layer.effectDiscard(Effect.die(noUserManager)));

			const died = yield* bridged(freshPath(), dying).pipe(Effect.sandbox, Effect.flip, Effect.map(Cause.squash));

			expect(died).toBe(noUserManager);
		}),
	));

const delegate = {
	name: "scout",
	message: "Look.",
	role: "leaf",
	model: "openai/gpt-6-luna",
	goal: "Cap the retries.",
};

const Started = Schema.Struct({ ref: Schema.String });

test("a watch, a serve and a delegate start in their caller's folder, a delegate that names a cwd starts there, and a call that names no folder starts in the session's", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());
			const worktree = `${scratch}/worktree`;
			const other = `${scratch}/other`;

			yield* Effect.promise(() => Bun.$`mkdir -p ${worktree} ${other}`.quiet());

			const replies = yield* Effect.forEach(
				[
					{ tool: "watch", params: watch, cwd: worktree },
					{ tool: "serve", params: { name: "dev server", command: "bun dev" }, cwd: worktree },
					{ tool: "delegate", params: delegate, cwd: worktree },
					{ tool: "delegate", params: { ...delegate, name: "scout two", cwd: "../other" }, cwd: worktree },
					{ tool: "watch", params: { ...watch, name: "lint" } },
				],
				(asking) => bridge.asked(asking, Started),
			);

			expect({
				started: Arr.map(replies, ({ details }) => details.ref),
				folders: Arr.map(bridge.specs, ({ cwd }) => cwd),
			}).toEqual({
				started: ["watch-1", "serve-2", "delegate-3", "delegate-4", "watch-5"],
				folders: [worktree, worktree, worktree, other, sessionFolder],
			});
		}),
	));

const Listed = Schema.Struct({ work: Schema.Array(Schema.Record(Schema.String, Schema.String)) });

test("ls names each piece of live work with its terminal and the group that holds it, and none once it is cancelled", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());

			yield* bridge.asked({ tool: "watch", params: watch }, Started);
			yield* bridge.asked({ tool: "group", params: { name: "checks", of: [{ ref: "watch-1" }] } }, Started);

			const live = yield* bridge.asked({ tool: "ls", params: {} }, Listed);

			yield* bridge.asked({ tool: "cancel", params: { of: [{ ref: "group-2" }] } }, Schema.Json);

			const left = yield* bridge.asked({ tool: "ls", params: {} }, Listed);

			expect({ live: live.details.work, left: left.details.work }).toEqual({
				live: [
					{ ref: "watch-1", kind: "watch", name: "unit tests", terminal: "t1", group: "group-2" },
					{ ref: "group-2", kind: "group", name: "checks" },
				],
				left: [],
			});
		}),
	));

const Peek = Schema.Struct({
	ready: Schema.Array(Schema.String),
	running: Schema.Array(Schema.String),
	messagePending: Schema.Boolean,
});

const wait = { tool: "wait", params: {} };

test("a wait returns once the watch it waits for settles and names it, a second wait names it again, and the turn's end still delivers the result", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());

			yield* bridge.ledger((ledger) => ledger.runStarted);
			yield* bridge.asked({ tool: "watch", params: watch }, Started);

			const waiting = yield* Effect.forkChild(bridge.asked(wait, Peek));

			yield* Queue.offer(bridge.notices, exited("t1"));

			const first = yield* Fiber.join(waiting);
			const second = yield* bridge.asked(wait, Peek);
			const verdict = yield* bridge.ledger((ledger) => ledger.turnEnded);

			const delivered = Match.valueTags(verdict, {
				Continue: ({ results }) => Arr.map(results, ({ ref }) => String(ref)),
				Idle: () => [],
				Finish: () => [],
			});

			expect({ first: first.details, second: second.details, delivered }).toEqual({
				first: { ready: ["watch-1"], running: [], messagePending: false },
				second: { ready: ["watch-1"], running: [], messagePending: false },
				delivered: ["watch-1"],
			});
		}),
	));

test("a watch that settles after its wait returned for a queued message still wakes the idle root", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());

			yield* bridge.ledger((ledger) => ledger.runStarted);
			yield* bridge.asked({ tool: "watch", params: watch }, Started);

			bridge.human.queuedMessage = true;

			const stopped = yield* bridge.asked(wait, Peek);

			yield* bridge.ledger((ledger) => ledger.wentIdle);
			yield* Queue.offer(bridge.notices, exited("t1"));

			yield* eventually(
				Effect.sync(() => bridge.woken.length > 0),
				"5 seconds",
			);

			expect({ stopped: stopped.details, woken: Arr.map(bridge.woken, ({ ref }) => String(ref)) }).toEqual({
				stopped: { ready: [], running: ["watch-1"], messagePending: true },
				woken: ["watch-1"],
			});
		}),
	));

test("a caller that hangs up mid-wait leaves the bridge answering and the watch's result for the turn's end", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged(freshPath());

			yield* bridge.ledger((ledger) => ledger.runStarted);
			yield* bridge.asked({ tool: "watch", params: watch }, Started);

			const waiting = yield* Effect.forkChild(bridge.asked(wait, Peek));

			yield* eventually(
				Effect.sync(() => bridge.human.asked > 0),
				"5 seconds",
			);
			yield* Fiber.interrupt(waiting);

			const live = yield* bridge.asked({ tool: "ls", params: {} }, Listed);

			yield* Queue.offer(bridge.notices, exited("t1"));
			yield* eventually(
				bridge.ledger((ledger) => Effect.map(ledger.live, Arr.isReadonlyArrayEmpty)),
				"5 seconds",
			);

			const verdict = yield* bridge.ledger((ledger) => ledger.turnEnded);

			const delivered = Match.valueTags(verdict, {
				Continue: ({ results }) => Arr.map(results, ({ ref }) => String(ref)),
				Idle: () => [],
				Finish: () => [],
			});

			expect({ live: Arr.map(live.details.work, ({ ref }) => ref), delivered }).toEqual({
				live: ["watch-1"],
				delivered: ["watch-1"],
			});
		}),
	));

const piOfTest = { registerTool: Function.constVoid, sendMessage: Function.constVoid, appendEntry: Function.constVoid };

type Notify = (message: string, type?: "info" | "warning" | "error") => void;

const startedIn = (dir: string, notify: Notify = Function.constVoid) => ({
	cwd: dir,
	hasUI: false,
	ui: { notify, setEditorText: Function.constVoid },
	model: luna,
	modelRegistry: {
		getAll: () => [luna],
		getApiKeyForProvider: () => Promise.resolve("key"),
		hasConfiguredAuth: () => true,
	},
	sessionManager: {
		getEntries: () => [],
		getBranch: () => [],
		getSessionDir: () => dir,
		getSessionId: () => "root",
	},
	hasPendingMessages: () => false,
});

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped());

type Unused = (event: never, ctx: never) => void;

interface Hooks {
	session_start: (event: SessionStartEvent, ctx: ReturnType<typeof startedIn>) => Promise<void>;
	input: Unused;
	agent_start: Unused;
	agent_before_settle: Unused;
	agent_settled: Unused;
	session_before_switch: Unused;
	session_before_fork: Unused;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

type Owned = Pick<Hooks, "session_start" | "session_shutdown">;

const ownedWorkIn = (dir: string, env: Readonly<Record<string, string>>, socket: string): Owned => {
	const hooks: Partial<Hooks> = {};

	ownedWorkWith([])(dir, env, socket)({
		...piOfTest,
		on: <Name extends keyof Hooks>(event: Name, hook: Hooks[Name]) => {
			hooks[event] = hook;
		},
	});

	return {
		session_start: Option.getOrThrow(Option.fromUndefinedOr(hooks.session_start)),
		session_shutdown: Option.getOrThrow(Option.fromUndefinedOr(hooks.session_shutdown)),
	};
};

interface Life {
	readonly start: SessionStartEvent["reason"];
	readonly end: SessionShutdownEvent["reason"];
}

const lived = (owned: Owned, ctx: ReturnType<typeof startedIn>, { start, end }: Life) =>
	Effect.acquireRelease(
		Effect.promise(() => owned.session_start({ type: "session_start", reason: start }, ctx)),
		() => Effect.promise(() => owned.session_shutdown({ type: "session_shutdown", reason: end })),
	);

test("a root's control socket answers ls with only its owner let in as soon as each session start resolves, is gone after each shutdown, and a delegate's session binds none", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const rootPath = `${dir}/root.sock`;
			const delegatePath = `${dir}/delegate.sock`;
			const env = { PATH: Bun.env["PATH"] ?? "/bin" };
			const rootWork = ownedWorkIn(dir, env, rootPath);
			const ls = yield* encodeAsking({ tool: "ls", params: {} });

			const answered = Effect.gen(function* () {
				const { details } = yield* sentTo(rootPath)(ls, Listed);
				const { mode } = yield* fs.stat(rootPath);

				return { work: details.work, mode: mode.toString(8) };
			});

			const lives = yield* Effect.forEach(
				[
					{ start: "startup", end: "reload" },
					{ start: "reload", end: "new" },
					{ start: "new", end: "quit" },
				] as const,
				(life) =>
					Effect.gen(function* () {
						const rootLife = lived(rootWork, startedIn(dir), life);
						const seen = yield* Effect.scoped(Effect.andThen(rootLife, answered));

						return { ...seen, left: yield* fs.exists(rootPath) };
					}),
			);

			const child = { PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_SLICE: "pi-ow-test" };
			const owner = ownedWorkIn(dir, { ...env, ...child }, delegatePath);
			const ownerLife = lived(owner, startedIn(dir), { start: "startup", end: "quit" });
			const ownerBound = yield* Effect.scoped(Effect.andThen(ownerLife, fs.exists(delegatePath)));
			const bound = { work: [], mode: "140600", left: false };

			expect({ lives, ownerBound }).toEqual({ lives: [bound, bound, bound], ownerBound: false });
		}),
	));

test("a root whose control socket does not bind tells the human its path and why, and its session still starts", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const open = `${dir}/open`;
			const path = `${open}/root.sock`;
			const notices: Array<{ readonly message: string; readonly type: string | undefined }> = [];

			yield* fs.makeDirectory(open);
			yield* fs.chmod(open, 0o755);

			const rootWork = ownedWorkIn(dir, { PATH: Bun.env["PATH"] ?? "/bin" }, path);

			const notifying: Notify = (message, type) => {
				notices.push({ message, type });
			};

			yield* Effect.scoped(lived(rootWork, startedIn(dir, notifying), { start: "startup", end: "quit" }));

			expect({ notices, bound: yield* fs.exists(path) }).toEqual({
				notices: [
					{
						message: `ow cannot reach this session, its control socket ${path} did not open: other users can reach ${open}, mode 755`,
						type: "warning",
					},
				],
				bound: false,
			});
		}),
	));
