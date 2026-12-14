import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type { SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { fakePiEvents, run, spawned } from "#devtools/testing/index.ts";
import { agySessionInPi } from "#src/client/agy/index.ts";
import { ownedWork } from "#src/features/owned-work/index.ts";
import { agyLaunch } from "./index.ts";

const agentDir = `${import.meta.dirname}/../../../../agent`;

const luna = getBuiltinModel("openai", "gpt-6-luna");

const startedIn = (dir: string) => ({
	cwd: dir,
	hasUI: false,
	mode: "tui" as const,
	signal: undefined,
	ui: { input: () => Promise.resolve(""), notify: Function.constVoid, setEditorText: Function.constVoid },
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
		getSessionId: () => "r1",
	},
	hasPendingMessages: () => false,
});

type Unused = (event: never, ctx: never) => void;

interface Handlers {
	session_start: (event: SessionStartEvent, ctx: ReturnType<typeof startedIn>) => Promise<void>;
	input: Unused;
	agent_start: Unused;
	agent_end: Unused;
	agent_before_settle: Unused;
	agent_settled: Unused;
	session_before_switch: Unused;
	session_before_fork: Unused;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

const piIn = (dir: string, env: Readonly<Record<string, string>>) => {
	const { on, handlerOf } = fakePiEvents<Handlers>();

	ownedWork({ env, agentDir })({
		registerTool: Function.constVoid,
		sendMessage: Function.constVoid,
		appendEntry: Function.constVoid,
		on,
	});

	return Effect.acquireRelease(
		Effect.promise(() => handlerOf("session_start")({ type: "session_start", reason: "startup" }, startedIn(dir))),
		() => Effect.promise(() => handlerOf("session_shutdown")({ type: "session_shutdown", reason: "quit" })),
	);
};

test.each([
	{ name: "root", level: "1", readOnly: false, canDelegate: true },
	{ name: "level 2 worker", level: "2", readOnly: false, canDelegate: true },
	{ name: "level 3 worker", level: "3", readOnly: false, canDelegate: false },
	{ name: "read-only worker", level: "2", readOnly: true, canDelegate: false },
])("ow reaches the $name's own Pi, which allows delegation: $canDelegate", ({ level, readOnly, canDelegate }) =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();
			const runtime = `${dir}/run`;
			const brief = `${dir}/r1.delegate-1.brief.json`;

			yield* fs.makeDirectory(runtime, { mode: 0o700 });

			const worker = {
				PI_OWNED_WORK_LEVEL: level,
				PI_OWNED_WORK_ROLE: "worker",
				PI_OWNED_WORK_SLICE: "pi-ow-test",
				PI_OWNED_WORK_BRIEF: brief,
				PI_OWNED_WORK_AGY_AGENT: readOnly ? "pi-read-only" : "pi-worker",
				PI_OWNED_WORK_AGY_LOG: `${dir}/r1.agy.log`,
			};

			if (level !== "1") {
				yield* fs.writeFileString(
					brief,
					`{"model":{"provider":"antigravity","id":"gemini-4-neon"},"thinking":null,"readOnly":${String(readOnly)}}`,
				);
			}

			const base = {
				HOME: `${dir}/home`,
				XDG_CACHE_HOME: `${dir}/cache`,
				XDG_RUNTIME_DIR: runtime,
				PATH: Bun.env["PATH"] ?? "/bin",
			};

			const piEnv = level === "1" ? base : { ...base, ...worker };
			const session = yield* Effect.fromOption(agySessionInPi(piEnv));

			const { env } = yield* agyLaunch({
				agentDir,
				env: piEnv,
				session,
				piSession: Option.some({ file: Option.none(), id: "r1" }),
			});

			yield* piIn(dir, piEnv);

			const { code, stdout, stderr } = yield* spawned({ command: ["sh", "-c", "ow ls"], env, cwd: dir });

			expect({ code, stdout, stderr }).toEqual({ code: 0, stdout: '{"work":[]}\n', stderr: "" });

			const denied = yield* spawned({
				command: ["sh", "-c", "ow delegate --model missing/model --name probe --message probe"],
				env,
				cwd: dir,
			});

			expect(denied.code).toBe(1);
			expect(Str.includes('"NoDelegates"')(denied.stdout)).toBe(!canDelegate);
		}),
	),
);
