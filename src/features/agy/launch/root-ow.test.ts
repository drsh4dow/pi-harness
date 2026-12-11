import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type { SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";

import { fakePiEvents, run, spawned } from "#devtools/testing/index.ts";
import { AgySession } from "#src/client/agy/index.ts";
import { ownedWork } from "#src/features/owned-work/index.ts";
import { agyLaunch } from "./index.ts";

const agentDir = `${import.meta.dirname}/../../../../agent`;

const luna = getBuiltinModel("openai", "gpt-6-luna");

const startedIn = (dir: string) => ({
	cwd: dir,
	hasUI: false,
	ui: { notify: Function.constVoid, setEditorText: Function.constVoid },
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
	agent_before_settle: Unused;
	agent_settled: Unused;
	session_before_switch: Unused;
	session_before_fork: Unused;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

const rootPiIn = (dir: string, env: Readonly<Record<string, string>>) => {
	const { on, handlerOf } = fakePiEvents<Handlers>();

	ownedWork(env)({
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

test("ow ls, run as agy runs it with the env of its root's launch, gets its pi's bridge's reply", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const dir = yield* fs.makeTempDirectoryScoped();
			const runtime = `${dir}/run`;

			yield* fs.makeDirectory(runtime, { mode: 0o700 });

			const piEnv = {
				HOME: `${dir}/home`,
				XDG_CACHE_HOME: `${dir}/cache`,
				XDG_RUNTIME_DIR: runtime,
				PATH: Bun.env["PATH"] ?? "/bin",
			};

			const { env } = yield* agyLaunch({
				agentDir,
				env: piEnv,
				session: AgySession.cases.Root.make({}),
				piSession: Option.some({ file: Option.none(), id: "r1" }),
			});

			yield* rootPiIn(dir, piEnv);

			const { code, stdout, stderr } = yield* spawned({ command: ["sh", "-c", "ow ls"], env, cwd: dir });

			expect({ code, stdout, stderr }).toEqual({ code: 0, stdout: '{"work":[]}\n', stderr: "" });
		}),
	));
