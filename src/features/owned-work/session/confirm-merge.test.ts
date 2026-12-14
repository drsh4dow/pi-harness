import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type {
	ExtensionContext,
	ExtensionUIDialogOptions,
	SessionShutdownEvent,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Str from "effect/String";

import { fakePiEvents, run } from "#devtools/testing/index.ts";
import { type ConfirmMergeReply, confirmMerge } from "#src/client/control-socket/index.ts";
import { eventually } from "#src/primitives/eventually.ts";
import { ownedWorkWith } from "./session.ts";

const luna = getBuiltinModel("openai", "gpt-6-luna");

interface Asked {
	readonly title: string;
	readonly placeholder: string | undefined;
	readonly options: ExtensionUIDialogOptions | undefined;
}

interface Human {
	mode: ExtensionContext["mode"];
	readonly turn: AbortController;
	signal: AbortSignal | undefined;
	stale: boolean;
	honorsCancel: boolean;
	readonly asked: Array<Asked>;
	answer: (text: string | undefined) => void;
}

const humanAt = (): Human => {
	const turn = new AbortController();

	return {
		mode: "tui",
		turn,
		signal: turn.signal,
		stale: false,
		honorsCancel: true,
		asked: [],
		answer: Function.constVoid,
	};
};

const escaped = Option.getOrUndefined(Option.none<string>());

const live = <Value>(human: Human, read: () => Value): Value => {
	if (human.stale) {
		throw new Error("This extension ctx is stale after session replacement or reload.");
	}

	return read();
};

const startedIn = (dir: string, human: Human) => ({
	cwd: dir,
	hasUI: true,
	get mode() {
		return live(human, () => human.mode);
	},
	get signal() {
		return live(human, () => human.signal);
	},
	ui: {
		notify: Function.constVoid,
		setEditorText: Function.constVoid,
		input: (title: string, placeholder?: string, options?: ExtensionUIDialogOptions) => {
			const { promise, resolve } = Promise.withResolvers<string | undefined>();

			human.asked.push({ title, placeholder, options });
			human.answer = resolve;

			if (human.honorsCancel) {
				options?.signal?.addEventListener("abort", () => {
					resolve(escaped);
				});
			}

			return promise;
		},
	},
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

interface Handlers {
	session_start: (event: SessionStartEvent, ctx: ReturnType<typeof startedIn>) => Promise<void>;
	input: Unused;
	agent_start: () => Promise<void>;
	agent_end: () => void;
	agent_before_settle: Unused;
	agent_settled: () => Promise<void>;
	session_before_switch: Unused;
	session_before_fork: Unused;
	session_shutdown: (event: SessionShutdownEvent) => Promise<void>;
}

const acpWorker = {
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "pi-ow-test",
	PI_OWNED_WORK_AGY_AGENT: "pi-worker",
	PI_OWNED_WORK_AGY_LOG: "/d/o1.agy.log",
};

const target = {
	repo: "o/r",
	url: "https://github.com/o/r/pull/7",
	number: 7,
	base: "main",
	head: "9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	method: "squash",
} as const;

const piFor = (human: Human, roleEnv: Readonly<Record<string, string>> = {}) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const dir = yield* fs.makeTempDirectoryScoped();
		const { on, handlerOf } = fakePiEvents<Handlers>();
		const file = `${dir}/root.delegate-1.brief.json`;
		const worker = roleEnv["PI_OWNED_WORK_ROLE"] === "worker";
		const identity = worker ? { ...roleEnv, PI_OWNED_WORK_BRIEF: file } : roleEnv;

		if (worker) {
			yield* fs.writeFileString(file, '{"model":{"provider":"a","id":"b"},"thinking":null,"readOnly":false}');
		}

		const env = {
			PATH: Bun.env["PATH"] ?? "/bin",
			XDG_RUNTIME_DIR: `${dir}/run`,
			...identity,
		};

		ownedWorkWith([])(dir, env)({
			registerTool: Function.constVoid,
			sendMessage: Function.constVoid,
			appendEntry: Function.constVoid,
			on,
		});

		const shutdown = Effect.promise(() =>
			handlerOf("session_shutdown")({ type: "session_shutdown", reason: "quit" }),
		);

		yield* Effect.acquireRelease(
			Effect.promise(() =>
				handlerOf("session_start")({ type: "session_start", reason: "startup" }, startedIn(dir, human)),
			),
			() => shutdown,
		);

		return {
			ask: confirmMerge({ path: `${dir}/run/pi-ow-${String(process.pid)}.sock`, target }),
			runStarts: Effect.promise(() => handlerOf("agent_start")()),
			runEnds: Effect.sync(() => {
				handlerOf("agent_end")();
			}),
			settles: Effect.promise(() => handlerOf("agent_settled")()),
			shutdown,
		};
	});

const dialogOpened = (human: Human, count = 1) =>
	eventually(
		Effect.sync(() => human.asked.length >= count),
		"5 seconds",
	);

const decisionOf = (reply: ConfirmMergeReply) => reply.decision;

test("an exact PR number typed into the root's dialog confirms the merge, and the dialog shows the merge and blocks as a permission", () =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const asking = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);
			human.answer("7");

			const reply = yield* Fiber.join(asking);
			const [asked] = human.asked;

			expect({
				reply,
				lines: Str.split(asked?.title ?? "", "\n"),
				placeholder: asked?.placeholder,
				blockedKind: asked?.options?.blockedKind,
			}).toEqual({
				reply: { kind: "confirm-merge", decision: "confirmed" },
				lines: [
					"Confirm gh pr merge (squash) for o/r#7",
					"URL: https://github.com/o/r/pull/7",
					"Base: main",
					"Head: 9c1e2a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
					"Type 7 to merge (anything else or Escape cancels)",
				],
				placeholder: "7",
				blockedKind: "permission",
			});
		}),
	));

test.each([
	{ name: "the wrong number", answer: "8" },
	{ name: "Enter alone", answer: "" },
	{ name: "the number with a leading space", answer: " 7" },
	{ name: "the number with a trailing newline", answer: "7\n" },
	{ name: "unrelated text", answer: "merge it" },
	{ name: "Escape", answer: escaped },
])("$name typed into the root's dialog denies the merge", ({ answer }) =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const asking = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);
			human.answer(answer);

			const reply = yield* Fiber.join(asking);

			expect(decisionOf(reply)).toBe("denied");
		}),
	),
);

type Pi = Effect.Success<ReturnType<typeof piFor>>;

type Setup = (human: Human, pi: Pi) => Effect.Effect<void>;

const refusedRows: ReadonlyArray<{ readonly name: string; readonly setup: Setup }> = [
	...Arr.map(["rpc", "print", "json"] as const, (mode) => ({
		name: `a root in ${mode} mode`,
		setup: (human: Human, pi: Pi): Effect.Effect<void> =>
			Effect.andThen(
				pi.runStarts,
				Effect.sync(() => {
					human.mode = mode;
				}),
			),
	})),
	{ name: "an idle root", setup: () => Effect.void },
	{ name: "a root whose turn ended", setup: (_human, pi) => Effect.andThen(pi.runStarts, pi.runEnds) },
	{ name: "a root whose turn settled", setup: (_human, pi) => Effect.andThen(pi.runStarts, pi.settles) },
	{
		name: "a root whose turn has no signal",
		setup: (human, pi) =>
			Effect.andThen(
				pi.runStarts,
				Effect.sync(() => {
					human.signal = undefined;
				}),
			),
	},
	{
		name: "a root whose turn was aborted",
		setup: (human, pi) =>
			Effect.andThen(
				pi.runStarts,
				Effect.sync(() => {
					human.signal = AbortSignal.abort();
				}),
			),
	},
	{
		name: "a root whose ctx went stale",
		setup: (human, pi) =>
			Effect.andThen(
				pi.runStarts,
				Effect.sync(() => {
					human.stale = true;
				}),
			),
	},
];

test.each(refusedRows)("$name denies a merge without opening a dialog", ({ setup }) =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* setup(human, pi);

			const reply = yield* pi.ask;

			expect({ decision: decisionOf(reply), asked: human.asked.length }).toEqual({ decision: "denied", asked: 0 });
		}),
	),
);

test.each(["2", "3"])("an ACP worker at level %s cannot trigger a merge dialog", (level) =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human, { ...acpWorker, PI_OWNED_WORK_LEVEL: level });

			yield* pi.runStarts;

			const reply = yield* pi.ask;

			expect({ decision: decisionOf(reply), asked: human.asked.length }).toEqual({ decision: "denied", asked: 0 });
		}),
	),
);

test("a second merge request while a dialog is open is denied at once, and the open dialog still decides its own", () =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const first = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);

			const second = yield* pi.ask;

			human.answer("7");

			const decided = yield* Fiber.join(first);

			expect({ second: decisionOf(second), first: decisionOf(decided), asked: human.asked.length }).toEqual({
				second: "denied",
				first: "confirmed",
				asked: 1,
			});
		}),
	));

const cancelRows: ReadonlyArray<{ readonly name: string; readonly cancel: Setup }> = [
	{ name: "the turn ends", cancel: (_human, pi) => pi.runEnds },
	{ name: "the turn settles", cancel: (_human, pi) => pi.settles },
	{ name: "a new turn starts", cancel: (_human, pi) => pi.runStarts },
	{
		name: "the human aborts the turn",
		cancel: (human) =>
			Effect.sync(() => {
				human.turn.abort();
			}),
	},
	{ name: "the session shuts down", cancel: (_human, pi) => pi.shutdown },
];

test.each(cancelRows)("an open dialog is cancelled and never confirms when $name", ({ cancel }) =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const asking = yield* pi.ask.pipe(Effect.result, Effect.forkChild);

			yield* dialogOpened(human);
			yield* cancel(human, pi);

			const decided = yield* Fiber.join(asking);
			const signal = human.asked[0]?.options?.signal;

			expect({
				confirmed: Result.isSuccess(decided) && decided.success.decision === "confirmed",
				cancelled: signal?.aborted,
			}).toEqual({ confirmed: false, cancelled: true });
		}),
	),
);

test("a merge gate that hangs up cancels the open dialog, and the next request opens a fresh one", () =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const hungUp = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);
			yield* Fiber.interrupt(hungUp);
			yield* eventually(
				Effect.sync(() => human.asked[0]?.options?.signal?.aborted === true),
				"5 seconds",
			);

			const next = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human, 2);
			human.answer("7");

			const reply = yield* Fiber.join(next);

			expect(decisionOf(reply)).toBe("confirmed");
		}),
	));

test("an exact answer that arrives after the turn changed is denied, even from a dialog that ignores cancellation", () =>
	run(
		Effect.gen(function* () {
			const human = { ...humanAt(), honorsCancel: false };
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const asking = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);
			yield* pi.runEnds;
			yield* pi.runStarts;
			human.answer("7");

			const reply = yield* Fiber.join(asking);

			expect(decisionOf(reply)).toBe("denied");
		}),
	));

test("an exact answer that arrives after the human aborted the turn is denied, even from a dialog that ignores cancellation", () =>
	run(
		Effect.gen(function* () {
			const human = { ...humanAt(), honorsCancel: false };
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const asking = yield* Effect.forkChild(pi.ask);

			yield* dialogOpened(human);
			human.turn.abort();
			human.answer("7");

			const reply = yield* Fiber.join(asking);

			expect(decisionOf(reply)).toBe("denied");
		}),
	));

test("each merge asks again: a confirmed merge leaves no grant for the next one", () =>
	run(
		Effect.gen(function* () {
			const human = humanAt();
			const pi = yield* piFor(human);

			yield* pi.runStarts;

			const decisions = yield* Effect.forEach([1, 2], (count) =>
				Effect.gen(function* () {
					const asking = yield* Effect.forkChild(pi.ask);

					yield* dialogOpened(human, count);
					human.answer(count === 1 ? "7" : "");

					const reply = yield* Fiber.join(asking);

					return decisionOf(reply);
				}),
			);

			expect({ decisions, asked: human.asked.length }).toEqual({ decisions: ["confirmed", "denied"], asked: 2 });
		}),
	));
