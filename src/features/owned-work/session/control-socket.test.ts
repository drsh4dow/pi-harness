import { expect, spyOn, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type {
	InputEvent,
	InputEventResult,
	SessionShutdownEvent,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { run } from "#devtools/testing/index.ts";
import { ControlReply, ControlRequest, request } from "#src/client/control-socket/index.ts";
import { ownedWorkWith } from "./session.ts";

const luna = getBuiltinModel("openai", "gpt-6-luna");

type Notify = (message: string, type?: "info" | "warning" | "error") => void;

const startedIn = (dir: string, notify: Notify = Function.constVoid) => ({
	cwd: dir,
	hasUI: false,
	mode: "tui" as const,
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

type Unused = (event: never, ctx: never) => void;

interface Hooks {
	before_provider_request: Unused;
	session_start: (event: SessionStartEvent, ctx: ReturnType<typeof startedIn>) => Promise<void>;
	input: (
		event: InputEvent,
		ctx: ReturnType<typeof startedIn> & { shutdown: () => void; thinkingLevel: "high" },
	) => InputEventResult | Promise<InputEventResult>;
	agent_start: Unused;
	agent_before_settle: Unused;
	agent_settled: Unused;
	session_before_switch: Unused;
	session_before_fork: Unused;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

type Owned = Pick<Hooks, "session_start" | "input" | "session_shutdown">;

const pi = {
	registerCommand: Function.constVoid,
	registerTool: Function.constVoid,
	sendMessage: Function.constVoid,
	appendEntry: Function.constVoid,
};

const ownedWorkIn = (dir: string, env: Readonly<Record<string, string>>): Owned => {
	const hooks: Partial<Hooks> = {};

	ownedWorkWith([])(dir, env)({
		...pi,
		on: <Name extends keyof Hooks>(event: Name, hook: Hooks[Name]) => {
			hooks[event] = hook;
		},
	});

	return {
		session_start: Option.getOrThrow(Option.fromUndefinedOr(hooks.session_start)),
		input: Option.getOrThrow(Option.fromUndefinedOr(hooks.input)),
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

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped());

const envIn = (runtime: string) => ({ PATH: Bun.env["PATH"] ?? "/bin", XDG_RUNTIME_DIR: runtime });

const socketIn = (runtime: string) => `${runtime}/pi-ow-${String(process.pid)}.sock`;

const Listed = Schema.Struct({ work: Schema.Array(Schema.Json) });

test("a root's control socket answers ls for its owner alone once each session start resolves, the next start after /reload, /new or /resume binds the same path again, and none is left after each shutdown", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const path = socketIn(`${dir}/run`);
			const rootWork = ownedWorkIn(dir, envIn(`${dir}/run`));
			const ls = yield* Schema.encodeEffect(ControlRequest)({ tool: "ls", params: {}, cwd: dir });

			const answered = Effect.gen(function* () {
				const replied = yield* request({ path, line: ls });
				const { isError, details } = yield* Schema.decodeEffect(ControlReply)(replied);
				const listed = yield* Schema.decodeUnknownEffect(Listed)(details);
				const { mode } = yield* fs.stat(path);

				return { isError, work: listed.work, mode: mode.toString(8) };
			});

			const lives = yield* Effect.forEach(
				[
					{ start: "startup", end: "reload" },
					{ start: "reload", end: "new" },
					{ start: "new", end: "resume" },
					{ start: "resume", end: "quit" },
				] as const,
				(life) =>
					Effect.gen(function* () {
						const rootLife = lived(rootWork, startedIn(dir), life);
						const seen = yield* rootLife.pipe(Effect.andThen(answered), Effect.scoped);

						return { ...seen, left: yield* fs.exists(path) };
					}),
			);

			const bound = { isError: false, work: [], mode: "140600", left: false };

			expect(lives).toEqual([bound, bound, bound, bound]);
		}),
	));

const acp = { PI_OWNED_WORK_AGY_AGENT: "pi-worker", PI_OWNED_WORK_AGY_LOG: "/d/o1.agy.log" };

test.each([
	{ name: "a native worker", level: "2", env: {}, socket: false },
	{ name: "a native worker", level: "3", env: {}, socket: false },
	{ name: "an ACP worker", level: "2", env: acp, socket: true },
	{ name: "an ACP worker", level: "3", env: acp, socket: true },
	{
		name: "a read-only ACP worker",
		level: "2",
		env: { ...acp, PI_OWNED_WORK_AGY_AGENT: "pi-read-only" },
		socket: true,
	},
	{
		name: "a worker carrying a stale socket",
		level: "2",
		env: { ...acp, PI_OWNED_WORK_SOCK: "/stale" },
		socket: false,
	},
])("$name at level $level: own control socket=$socket, none after shutdown", ({ level, env, socket }) =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const path = socketIn(dir);
			const file = `${dir}/root.delegate-1.brief.json`;
			const readOnly = "PI_OWNED_WORK_AGY_AGENT" in env && env.PI_OWNED_WORK_AGY_AGENT === "pi-read-only";

			yield* fs.writeFileString(
				file,
				`{"model":{"provider":"a","id":"b"},"thinking":null,"readOnly":${String(readOnly)}}`,
			);

			const worker = ownedWorkIn(dir, {
				...envIn(dir),
				PI_OWNED_WORK_ROLE: "worker",
				PI_OWNED_WORK_LEVEL: level,
				PI_OWNED_WORK_SLICE: "pi-ow-test",
				PI_OWNED_WORK_BRIEF: file,
				...env,
			});

			const ls = yield* Schema.encodeEffect(ControlRequest)({ tool: "ls", params: {}, cwd: dir });
			const life = lived(worker, startedIn(dir), { start: "startup", end: "quit" });

			yield* Effect.scoped(
				Effect.gen(function* () {
					yield* life;

					const bound = yield* fs.exists(path);

					expect(bound).toBe(socket);

					if (socket) {
						const reply = yield* Effect.flatMap(request({ path, line: ls }), Schema.decodeEffect(ControlReply));

						const line = yield* Schema.encodeEffect(ControlRequest)({
							tool: "select_work",
							params: { folder: "project/work", mode: "start" },
							cwd: dir,
						});

						const selection = yield* Effect.flatMap(request({ path, line }), Schema.decodeEffect(ControlReply));

						expect(reply.isError).toBe(false);
						expect(selection).toMatchObject({ isError: true, details: { error: "NotPrimary" } });
					}
				}),
			);

			const left = yield* fs.exists(path);

			expect(left).toBe(false);
		}),
	),
);

test("steering after a worker switches models does not reject the launch", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const file = `${dir}/root.delegate-1.brief.json`;

			yield* fs.writeFileString(file, '{"model":{"provider":"a","id":"b"},"thinking":null,"readOnly":false}');

			const worker = ownedWorkIn(dir, {
				...envIn(dir),
				PI_OWNED_WORK_ROLE: "worker",
				PI_OWNED_WORK_LEVEL: "2",
				PI_OWNED_WORK_SLICE: "pi-ow-test",
				PI_OWNED_WORK_BRIEF: file,
			});

			const ctx = { ...startedIn(dir), shutdown: Function.constVoid, thinkingLevel: "high" as const };

			const steer: InputEvent = {
				type: "input",
				source: "interactive",
				text: "Also check X.",
				streamingBehavior: "steer",
			};

			yield* lived(worker, ctx, { start: "startup", end: "quit" });

			const result = yield* Effect.promise(() => Promise.resolve(worker.input(steer, ctx)));
			const rejected = yield* fs.exists(`${dir}/root.delegate-1.rejection`);

			expect(result.action).toBe("continue");
			expect(rejected).toBe(false);
		}),
	));

const printed = Effect.acquireRelease(
	Effect.sync(() => Arr.map(["log", "error", "warn"] as const, (method) => spyOn(console, method))),
	(spies) =>
		Effect.sync(() => {
			for (const spy of spies) {
				spy.mockRestore();
			}
		}),
).pipe(
	Effect.map(
		(spies) => () =>
			Arr.flatMap(spies, (spy) => Arr.map(spy.mock.calls, (args) => Arr.join(Arr.map(args, String), " "))),
	),
);

test("a root whose control socket does not bind tells the human its path and why once, in a notice, and its session still starts", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* tempDir;
			const open = `${dir}/open`;
			const path = socketIn(open);
			const notices: Array<{ readonly message: string; readonly type: string | undefined }> = [];

			yield* fs.makeDirectory(open);
			yield* fs.chmod(open, 0o755);

			const lines = yield* printed;

			const notifying: Notify = (message, type) => {
				notices.push({ message, type });
			};

			const rootWork = ownedWorkIn(dir, envIn(open));

			yield* Effect.scoped(lived(rootWork, startedIn(dir, notifying), { start: "startup", end: "quit" }));

			expect({
				notices,
				printed: Arr.filter(lines(), Str.includes(path)),
				bound: yield* fs.exists(path),
			}).toEqual({
				notices: [
					{
						message: `ow cannot reach this session: its control socket ${path} did not open: other users can reach ${open}, mode 755`,
						type: "warning",
					},
				],
				printed: [],
				bound: false,
			});
		}),
	));
