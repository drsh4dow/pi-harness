import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { labelRequests, run, scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { PI_OWNED_WORK_SOCK, ow, request } from "#src/client/control-socket/index.ts";
import { piCliLayer, piHost, piSessionsLayer } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Hc, HcNotice, type RunSpec, Slices, TerminalAddress, TerminalEnd } from "#src/client/terminals/index.ts";
import { Self } from "#src/features/owned-work/child.ts";
import { Host, Ledger, ledgerLayer } from "#src/features/owned-work/ledger/index.ts";
import type { Settled } from "#src/features/owned-work/work.ts";
import { entryKind, lastFolder, selectWork } from "#src/features/state-folder/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { Bridge } from "./bridge.ts";
import { Tools } from "./tools.ts";

const scratch = scratchFolder("owned-work-bridge");

const root = Self.Root({ role: "root", level: 1 });

const luna = getBuiltinModel("openai", "gpt-6-luna");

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
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
		piSessionsLayer,
		piCliLayer(["/entrypoint.ts"]),
		briefSourcesLayer,
	);

	const ledger = ledgerLayer({
		self: root,
		passEnv: { HOME: scratch, PATH: Bun.env["PATH"] ?? "/bin" },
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

const bridges = { opened: 0 };

const freshPath = () => `${scratch}/${String((bridges.opened += 1))}/pi.sock`;

const sessionFolder = "/";

interface Bridging {
	readonly self?: Self;
	readonly readOnly?: boolean;
	readonly servicesFor?: typeof servicesOf;
	readonly socket?: string;
}

const bridged = ({ self = root, readOnly = false, servicesFor = servicesOf, socket }: Bridging = {}) =>
	Effect.gen(function* () {
		const path = freshPath();

		const world: Outside = {
			specs: [],
			woken: [],
			notices: yield* Queue.unbounded<HcNotice>(),
			human: { queuedMessage: false, asked: 0 },
		};

		const host = piHost(servicesFor(world));
		const tools = Tools.register({ registerTool: Function.constVoid }, host, self, { dir: scratch }, readOnly);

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

		const session = SessionManager.inMemory();
		const env = { HOME: scratch, HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: socket };
		const pi = { appendEntry: session.appendCustomEntry.bind(session) };
		const selection = socket === undefined ? Option.none() : Option.some(selectWork({ host, pi, session, env }));
		const opening = { host, path, ctx, tools, env: {}, selection };

		const { close } = yield* Effect.acquireRelease(Bridge.opened(opening), () =>
			Effect.promise(() => host.dispose()),
		);

		const sent = <Details>(line: string, details: Schema.Decoder<Details>) =>
			Effect.flatMap(request({ path, line }), replyWith(details));

		return {
			...world,
			session,
			path,
			tools,
			close,
			sent,
			asked: <Details>(asking: Asking, details: Schema.Decoder<Details>) =>
				Effect.flatMap(encodeAsking({ cwd: sessionFolder, ...asking }), (line) => sent(line, details)),
			ledger: <Value>(use: (ledger: (typeof Ledger)["Service"]) => Effect.Effect<Value>) =>
				Effect.promise(() => host.run(Effect.flatMap(Ledger, use))),
		};
	});

test("two socket selections publish in branch order even when the first label needs a retry", () =>
	run(
		Effect.gen(function* () {
			const socket = `${scratch}/hc.sock`;
			const requests: Array<string> = [];

			const server = Bun.listen({
				unix: socket,
				socket: {
					data: (client, chunk) => {
						requests.push(chunk.toString());

						if (requests.length === 1) {
							client.end();
						} else if (requests.length === 4) {
							client.write('{"error":{"message":"label rejected"}}\n');
						} else {
							client.write('{"result":{"address":"t1"}}\n');
						}
					},
				},
			});

			yield* Effect.addFinalizer(() =>
				Effect.sync(() => {
					server.stop(true);
				}),
			);

			const bridge = yield* bridged({ socket });

			const choose = (folder: string) =>
				bridge.asked({ tool: "select_work", params: { folder, mode: "start" } }, Schema.Json);

			const first = yield* Effect.forkChild(choose("project/a"));

			yield* eventually(
				Effect.sync(() => requests.length > 0),
				"2 seconds",
			);
			const second = yield* choose("project/b");
			const alpha = `${scratch}/.local/state/pi-agent/project/a`;
			const beta = `${scratch}/.local/state/pi-agent/project/b`;

			expect((yield* Fiber.join(first)).isError).toBeFalse();
			expect(second.isError).toBeFalse();
			expect(lastFolder(bridge.session.getBranch())).toEqual(Option.some(beta));

			const labels = yield* labelRequests(requests);

			expect(Arr.map(labels, ({ params }) => params.labels[entryKind])).toEqual([alpha, alpha, beta]);

			const rejected = yield* choose("project/b");

			expect(rejected.isError).toBeFalse();
			expect(rejected.details).toHaveProperty("warning");
			expect(bridge.session.getBranch()).toHaveLength(2);
		}),
	));

const watch = { name: "unit tests", command: "sleep 1" };

const exited = (terminal: string) =>
	HcNotice.Ended({
		terminal: TerminalAddress(terminal),
		end: TerminalEnd.Exited({ code: Option.some(0), signal: Option.none() }),
	});

const Refusal = Schema.Struct({ error: Schema.String });

test("a line that is no request, a tool the bridge lacks, a request with no folder and params the tool's own schema refuses each get an error reply, and nothing starts", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();
			const noFolder = yield* encodeAsking({ tool: "ls", params: {} });

			const replies = yield* Effect.all([
				bridge.sent("ls", Refusal),
				bridge.sent(noFolder, Refusal),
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
				refused: [true, true, true, true, true, true, true],
				errors: ["BadRequest", "BadRequest", "BadRequest", "BadParams", "BadParams", "BadParams", "UnknownRef"],
				started: [],
			});
		}),
	));

test("a tool that dies gets an error reply, and the bridge still answers the next call", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();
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

			const died = yield* bridged({ servicesFor: dying }).pipe(
				Effect.sandbox,
				Effect.flip,
				Effect.map(Cause.squash),
			);

			expect(died).toBe(noUserManager);
		}),
	));

const delegate = {
	name: "scout",
	message: "Look.",
	model: "openai/gpt-6-luna",
};

const Started = Schema.Struct({ ref: Schema.String });

test("a watch, a serve and a delegate start in their caller's folder, and a delegate that names a cwd starts there", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const bridge = yield* bridged();
			const worktree = `${scratch}/worktree`;
			const other = `${scratch}/other`;

			yield* fs.makeDirectory(worktree, { recursive: true });
			yield* fs.makeDirectory(other, { recursive: true });

			const replies = yield* Effect.forEach(
				[
					{ tool: "watch", params: watch, cwd: worktree },
					{ tool: "serve", params: { name: "dev server", command: "bun dev" }, cwd: worktree },
					{ tool: "delegate", params: delegate, cwd: worktree },
					{ tool: "delegate", params: { ...delegate, name: "scout two", cwd: "../other" }, cwd: worktree },
					{ tool: "watch", params: { ...watch, name: "lint" }, cwd: other },
				],
				(asking) => bridge.asked(asking, Started),
			);

			expect({
				started: Arr.map(replies, ({ details }) => details.ref),
				folders: Arr.map(bridge.specs, ({ cwd }) => cwd),
			}).toEqual({
				started: ["watch-1", "serve-2", "delegate-3", "delegate-4", "watch-5"],
				folders: [worktree, worktree, worktree, other, other],
			});
		}),
	));

test("a watch's check command runs through the check wrapper as pi's own watch would, and other commands run as given", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();

			yield* bridge.asked({ tool: "watch", params: { name: "unit tests", command: "bun test" } }, Started);
			yield* bridge.asked({ tool: "watch", params: { name: "nap", command: "sleep 1" } }, Started);

			const [checked = "", plain = ""] = Arr.map(bridge.specs, ({ argv }) => Arr.join(argv, " "));

			expect({
				checked: /'[^']*\/agent\/bin\/check' -- bun test/u.test(checked),
				plain: Str.includes("agent/bin/check")(plain),
			}).toEqual({ checked: true, plain: false });
		}),
	));

test.each([
	{ level: 2, readOnly: true },
	{ level: 3, readOnly: false },
] as const)("ow refuses delegation at level $level, readOnly=$readOnly", ({ level, readOnly }) =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged({ self: Self.Delegate({ role: "worker", level, slice: "s" }), readOnly });
			const reply = yield* bridge.asked({ tool: "delegate", params: delegate }, Schema.Json);

			expect({ reply, started: bridge.specs }).toEqual({
				reply: { isError: true, details: { error: "NoDelegates", message: "this session starts no delegates" } },
				started: [],
			});
		}),
	),
);

const Listed = Schema.Struct({ work: Schema.Array(Schema.Record(Schema.String, Schema.String)) });

test("ls names each piece of live work with its terminal and the group that holds it, and none once it is cancelled", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();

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

const deliveredAtTurnEnd = (bridge: Effect.Success<ReturnType<typeof bridged>>) =>
	Effect.map(
		bridge.ledger((ledger) => ledger.turnEnded),
		(verdict) =>
			Match.valueTags(verdict, {
				Continue: ({ results }) => Arr.map(results, ({ ref }) => String(ref)),
				Idle: () => [],
				Finish: () => [],
			}),
	);

test("a wait returns once the watch it waits for settles and names it without taking it, a second wait names it again, and the turn's end still delivers the result", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();

			yield* bridge.ledger((ledger) => ledger.runStarted);
			yield* bridge.asked({ tool: "watch", params: watch }, Started);

			const waiting = yield* Effect.forkChild(bridge.asked(wait, Peek));

			yield* Queue.offer(bridge.notices, exited("t1"));

			const first = yield* Fiber.join(waiting);
			const second = yield* bridge.asked(wait, Peek);
			const delivered = yield* deliveredAtTurnEnd(bridge);

			expect({ first: first.details, second: second.details, delivered }).toEqual({
				first: { ready: ["watch-1"], running: [], messagePending: false },
				second: { ready: ["watch-1"], running: [], messagePending: false },
				delivered: ["watch-1"],
			});
		}),
	));

test("a wait that times out names the work still running, and a watch that settles after it still wakes the idle root", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();

			yield* bridge.ledger((ledger) => ledger.runStarted);
			yield* bridge.asked({ tool: "watch", params: watch }, Started);

			const timedOut = yield* bridge.asked({ tool: "wait", params: { timeout: 0.05 } }, Peek);

			yield* bridge.ledger((ledger) => ledger.wentIdle);
			yield* Queue.offer(bridge.notices, exited("t1"));

			yield* eventually(
				Effect.sync(() => bridge.woken.length > 0),
				"5 seconds",
			);

			expect({ timedOut: timedOut.details, woken: Arr.map(bridge.woken, ({ ref }) => String(ref)) }).toEqual({
				timedOut: { ready: [], running: ["watch-1"], messagePending: false },
				woken: ["watch-1"],
			});
		}),
	));

test("a caller that hangs up mid-wait leaves the bridge answering and the watch's result for the turn's end", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();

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

			const delivered = yield* deliveredAtTurnEnd(bridge);

			expect({ live: Arr.map(live.details.work, ({ ref }) => ref), delivered }).toEqual({
				live: ["watch-1"],
				delivered: ["watch-1"],
			});
		}),
	));

test("a closed bridge removes its socket, and a request after it reaches no ledger", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const bridge = yield* bridged();

			yield* bridge.close;

			const failure = yield* Effect.flip(bridge.asked({ tool: "watch", params: watch }, Started));
			const live = yield* bridge.ledger((ledger) => ledger.live);
			const socket = yield* fs.exists(bridge.path);

			expect({ unreachable: failure._tag, socket, live }).toEqual({
				unreachable: "ControlSocketError",
				socket: false,
				live: [],
			});
		}),
	));

const owRuntime = briefSourcesLayer.pipe(Layer.provideMerge(NodeServices.layer), ManagedRuntime.make);

test("ow watch reaches the bridge, which starts the watch in ow's folder and prints its handle", () =>
	run(
		Effect.gen(function* () {
			const bridge = yield* bridged();
			const worktree = `${scratch}/ow-worktree`;
			const argv = ["watch", "--name", "unit tests", "--", "sleep", "1"];
			const asked = ow({ argv, env: { [PI_OWNED_WORK_SOCK]: bridge.path }, cwd: worktree });
			const report = yield* Effect.promise(() => owRuntime.runPromise(asked));

			expect({ report, folders: Arr.map(bridge.specs, ({ cwd }) => cwd) }).toEqual({
				report: {
					stdout: '{"ref":"watch-1","kind":"watch","terminal":"t1","next":"End your turn and watch-1 wakes you."}',
					stderr: "",
					exitCode: 0,
				},
				folders: [worktree],
			});
		}),
	));

test("the delegate tool takes exactly the parameters ow delegate sends", () =>
	run(
		Effect.gen(function* () {
			const { tools } = yield* bridged();

			const names = Option.map(tools.delegate, ({ parameters }) =>
				Arr.sort(Rec.keys(parameters.properties), Str.Order),
			);

			expect(names).toEqual(
				Option.some([
					"continues",
					"cwd",
					"fast",
					"group",
					"instructionsFile",
					"message",
					"model",
					"name",
					"thinking",
				]),
			);
		}),
	));
