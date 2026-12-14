import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { run as runTest } from "#devtools/testing/index.ts";
import { BriefSources } from "#src/client/brief-sources/index.ts";
import { PiCli, PiSessions, piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { SourceStamp } from "#src/client/source-stamp/index.ts";
import { Hc, HerdrApp, Slices } from "#src/client/terminals/index.ts";
import { Ledger, Transitions } from "#src/features/owned-work/ledger/index.ts";
import { MonotonicNanos, WorkRef } from "#src/features/owned-work/work.ts";
import { noRuns } from "./confirm-merge.ts";
import { take } from "./handover.ts";
import { type Current, awaitOn, cancelUnless, delegatesDirOf, end, exitsWhenPromptResolves } from "./session.ts";

const rows = [
	{ mode: "print", exits: true },
	{ mode: "json", exits: true },
	{ mode: "rpc", exits: false },
	{ mode: "tui", exits: false },
] as const;

const exitPhrase = (exits: boolean): string => (exits ? "exits" : "does not exit");

test.each(Arr.map(rows, (row) => ({ ...row, does: exitPhrase(row.exits) })))(
	"pi in $mode mode $does once its prompt resolves",
	({ mode, exits }) => {
		expect(exitsWhenPromptResolves(mode)).toBe(exits);
	},
);

test("a hook still waiting when the session shuts down ends with no reply, and a hook that dies still rejects", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const host = piHost(Layer.empty);
			const waiter = piHost(Layer.empty);
			const run = <Reply>(hook: Effect.Effect<Reply>): Promise<Reply | undefined> => waiter.run(awaitOn(host)(hook));
			const died = yield* Effect.exit(Effect.tryPromise({ try: () => run(Effect.die("boom")), catch: String }));
			const waiting = run(Effect.never);

			yield* Effect.promise(() => host.dispose());

			const reply = yield* Effect.promise(() => waiting);

			expect(died._tag).toBe("Failure");
			expect(reply).toBeUndefined();
		}),
	));

const places = [
	{ name: "a saved session keeps delegates beside it", sessionDir: "/s/", dir: /^\/s\/delegates$/u },
	{
		name: "a --no-session run keeps delegates in a temp folder named at random",
		sessionDir: "",
		dir: /^\/t\/pi-delegates-[0-9a-f-]{36}$/u,
	},
] as const;

test.each(places)("$name", ({ sessionDir, dir }) =>
	runTest(
		Effect.gen(function* () {
			const folder = yield* delegatesDirOf({ sessionDir, tmpDir: "/t/" });

			expect(folder).toMatch(dir);
		}),
	),
);

test("relative session folders resolve before a worker changes directory", () =>
	runTest(
		Effect.gen(function* () {
			const folder = yield* delegatesDirOf({ sessionDir: "./sessions", tmpDir: "/t" });

			expect(folder).toBe(`${process.cwd()}/sessions/delegates`);
		}),
	));

test("two --no-session runs never share a delegates folder", () =>
	runTest(
		Effect.gen(function* () {
			const temp = delegatesDirOf({ sessionDir: "", tmpDir: "/t/" });
			const first = yield* temp;
			const second = yield* temp;

			expect(first).not.toBe(second);
		}),
	));

const leaving = ({
	running,
	hasUI,
	agrees,
}: {
	readonly running: ReadonlyArray<string>;
	readonly hasUI: boolean;
	readonly agrees: boolean;
}) => {
	const asked = { times: 0 };
	const ledger = { running: Effect.succeed(Arr.map(running, WorkRef)) };

	const ctx = {
		hasUI,
		ui: {
			confirm: () => {
				asked.times += 1;

				return Promise.resolve(agrees);
			},
		},
	};

	return Effect.map(cancelUnless(ctx)(ledger), (reply) => ({ reply, asked: asked.times }));
};

const runningWork = ["delegate-1", "watch-2"];

test.each([
	{
		name: "with nothing running goes ahead without asking",
		running: [],
		hasUI: true,
		agrees: false,
		reply: {},
		asked: 0,
	},
	{
		name: "while work runs asks, and a yes goes ahead",
		running: runningWork,
		hasUI: true,
		agrees: true,
		reply: {},
		asked: 1,
	},
	{
		name: "while work runs asks, and a no keeps the session",
		running: runningWork,
		hasUI: true,
		agrees: false,
		reply: { cancel: true },
		asked: 1,
	},
	{
		name: "while work runs with no UI to ask goes ahead",
		running: runningWork,
		hasUI: false,
		agrees: false,
		reply: {},
		asked: 0,
	},
])("leaving a session $name", ({ reply, asked, ...situation }) =>
	Effect.gen(function* () {
		const left = yield* leaving(situation);

		expect(left).toEqual({ reply, asked });
	}).pipe(Effect.runPromise),
);

test("a session that shuts down for a reload is forgotten and closes its bridge before its ledger freezes, so no later hook or ow request reaches the frozen ledger", () => {
	const current: Current = { session: Option.none() };
	const sessionKnownAtFreeze: Array<boolean> = [];
	const bridge = { open: true };
	const bridgeOpenAtFreeze: Array<boolean> = [];

	const services = Layer.mergeAll(
		Layer.mock(Ledger)({
			freeze: Effect.sync(() => {
				sessionKnownAtFreeze.push(Option.isSome(current.session));
				bridgeOpenAtFreeze.push(bridge.open);

				return Transitions.initial("root", 4, MonotonicNanos(0n));
			}),
		}),
		Layer.mock(PiCli)({ release: Effect.void }),
		Layer.mock(Slices)({ wrap: (spec) => spec }),
		Layer.mock(Hc)({}),
		Layer.mock(PiSessions)({}),
		Layer.mock(HerdrApp)({}),
		Layer.mock(BriefSources)({}),
		Layer.mock(ClaudeUsage)({}),
		Layer.mock(SourceStamp)({}),
		NodeServices.layer,
	);

	current.session = Option.some({
		host: piHost(services),
		lineage: { agentKey: "k1", stamp: 7 },
		relay: { waiter: Option.none() },
		ownTerminal: Option.none(),
		passEnv: {},
		runs: noRuns(),
		closeBridge: Effect.sync(() => {
			bridge.open = false;
		}),
	});

	return Effect.gen(function* () {
		yield* end(current)({ type: "session_shutdown", reason: "reload" });

		expect({ sessionKnownAtFreeze, bridgeOpenAtFreeze, handedOver: Option.isSome(take()) }).toEqual({
			sessionKnownAtFreeze: [false],
			bridgeOpenAtFreeze: [false],
			handedOver: true,
		});
	}).pipe(Effect.runPromise);
});
