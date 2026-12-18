import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";

import { run } from "#devtools/testing/index.ts";
import { PI_OWNED_WORK_SOCK } from "#src/client/control-socket/index.ts";
import { PI_OWNED_WORK_BRIEF } from "#src/client/pi/index.ts";
import {
	AgySession,
	PI_OWNED_WORK_AGY_AGENT,
	PI_OWNED_WORK_AGY_LOG,
	acpLaunch,
	agyLogOf,
	agySessionInAgy,
	agySessionInPi,
	geminiDirOf,
	rootLogOf,
	writeAgyOffers,
} from "./index.ts";

const log = agyLogOf({ dir: "/state/delegates", id: "d1" });
const root = Option.some(AgySession.cases.Root.make({}));
const rootSocket = "/run/user/1000/pi-ow-42.sock";
const workerSocket = "/run/user/1000/pi-ow-43.sock";
const agyRoot = { PI_OWNED_WORK_ROLE: "root", [PI_OWNED_WORK_SOCK]: rootSocket };

const worker = {
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "2",
	PI_OWNED_WORK_SLICE: "s",
	[PI_OWNED_WORK_BRIEF]: "/state/delegates/d1.delegate-1.brief.json",
};

const acpWorker = { ...worker, [PI_OWNED_WORK_AGY_AGENT]: "pi-worker", [PI_OWNED_WORK_AGY_LOG]: log };

test("only a stamped root is an agy root, while Pi can also start unmarked", () => {
	expect([agySessionInPi({}), agySessionInAgy({})]).toEqual([root, Option.none()]);
	expect([agySessionInPi(agyRoot), agySessionInAgy(agyRoot)]).toEqual([root, root]);
});

test.each([
	{ PI_OWNED_WORK_ROLE: "worker" },
	{ PI_OWNED_WORK_ROLE: "leaf" },
	{ PI_OWNED_WORK_ROLE: "owner" },
	{ PI_OWNED_WORK_ROLE: "" },
	{ PI_OWNED_WORK_ROLE: "root" },
	{ ...agyRoot, [PI_OWNED_WORK_SOCK]: "" },
	{ ...agyRoot, [PI_OWNED_WORK_SOCK]: "  " },
	{ [PI_OWNED_WORK_SOCK]: rootSocket },
	worker,
])("a partial identity or a direct worker is not an ACP session: %o", (env) => {
	expect([agySessionInPi(env), agySessionInAgy(env)]).toEqual([Option.none(), Option.none()]);
});

test.each([
	{ PI_OWNED_WORK_LEVEL: "2" },
	{ PI_OWNED_WORK_SLICE: "s" },
	{ [PI_OWNED_WORK_BRIEF]: "/b" },
	{ [PI_OWNED_WORK_AGY_AGENT]: "pi-worker" },
	{ [PI_OWNED_WORK_AGY_LOG]: log },
	{ PI_OWNED_WORK_PUBLISH: "1" },
] as const)("a stray worker marker %o never produces a root", (marker) => {
	for (const env of [marker, { ...agyRoot, ...marker }]) {
		expect([agySessionInPi(env), agySessionInAgy(env)]).toEqual([Option.none(), Option.none()]);
	}
});

test.each([
	{ PI_OWNED_WORK_ROLE: undefined },
	{ PI_OWNED_WORK_ROLE: "root" },
	{ PI_OWNED_WORK_ROLE: "owner" },
	{ PI_OWNED_WORK_ROLE: "leaf" },
	{ PI_OWNED_WORK_LEVEL: undefined },
	{ PI_OWNED_WORK_LEVEL: "" },
	{ PI_OWNED_WORK_LEVEL: "1" },
	{ PI_OWNED_WORK_LEVEL: "2.5" },
	{ PI_OWNED_WORK_LEVEL: "03" },
	{ PI_OWNED_WORK_LEVEL: "4" },
	{ PI_OWNED_WORK_SLICE: undefined },
	{ PI_OWNED_WORK_SLICE: " " },
	{ [PI_OWNED_WORK_BRIEF]: undefined },
	{ [PI_OWNED_WORK_BRIEF]: " " },
	{ [PI_OWNED_WORK_AGY_AGENT]: undefined },
	{ [PI_OWNED_WORK_AGY_AGENT]: "pi-root" },
	{ [PI_OWNED_WORK_AGY_AGENT]: "pi-owner" },
	{ [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf" },
	{ [PI_OWNED_WORK_AGY_LOG]: undefined },
	{ [PI_OWNED_WORK_AGY_LOG]: " " },
] as const)("an ACP worker with %o is invalid both before and after launch", (invalid) => {
	const env = { ...acpWorker, ...invalid };

	expect(agySessionInPi(env)).toEqual(Option.none());
	expect(agySessionInAgy({ ...env, [PI_OWNED_WORK_SOCK]: workerSocket })).toEqual(Option.none());
});

const launchOf = (
	launched: Omit<Parameters<typeof acpLaunch>[0]["launched"], "piSessionId">,
	env: Readonly<Record<string, string | undefined>>,
) =>
	acpLaunch({
		launched: { ...launched, piSessionId: "d1" },
		logFile: log,
		geminiDir: geminiDirOf("/cache"),
		skillMask: "/cache/pi-agent/agy/skill-mask",
		binDir: "/pi/agent/bin",
		env,
	});

const correlation = (env: Readonly<Record<string, string>>) => ({
	PI_AGY_LAUNCH_ID: env["PI_AGY_LAUNCH_ID"] ?? "",
	PI_AGY_PI_SESSION_ID: "d1",
	PI_AGY_STARTED_AT: env["PI_AGY_STARTED_AT"] ?? "",
	PI_AGY_RECEIPT_PATH: `${log}.${env["PI_AGY_LAUNCH_ID"] ?? ""}.offers.json`,
});

const inherited = {
	HOME: "/home/u",
	PATH: "/usr/bin:/bin",
	EDITOR: undefined,
	HC_TERMINAL_ID: "t5",
	ANTIGRAVITY_AGENT: "1",
	ANTIGRAVITY_CONVERSATION_ID: "c1",
	PI_AGY_PRIMARY_SKILLS: "parent",
	PI_AGY_RECEIPT_PATH: "/stale",
	[PI_OWNED_WORK_SOCK]: rootSocket,
};

test.each(["pi-worker", "pi-read-only"] as const)(
	"%s requires a complete identity and gets its own Pi's socket at both levels",
	(agent) => {
		for (const level of ["2", "3"]) {
			const pi = { ...acpWorker, PI_OWNED_WORK_LEVEL: level, [PI_OWNED_WORK_AGY_AGENT]: agent };
			const session = Option.some(AgySession.cases.Worker.make({ agent, logFile: "/state/delegates/d1.agy.log" }));

			expect(agySessionInPi(pi)).toEqual(session);
			expect(agySessionInPi({ ...pi, [PI_OWNED_WORK_SOCK]: rootSocket })).toEqual(Option.none());
			expect(agySessionInAgy(pi)).toEqual(Option.none());
			expect(agySessionInAgy({ ...pi, [PI_OWNED_WORK_SOCK]: " " })).toEqual(Option.none());

			const { env } = launchOf({ agent, controlSocket: workerSocket }, { ...inherited, ...pi });

			expect(env).toEqual({
				...pi,
				...correlation(env),
				HOME: "/home/u",
				HC_TERMINAL_ID: "t5",
				[PI_OWNED_WORK_SOCK]: workerSocket,
				PATH: "/pi/agent/bin:/usr/bin:/bin",
			});
			expect(agySessionInAgy(env)).toEqual(session);
		}
	},
);

const rootLaunched = { agent: "pi-root", controlSocket: rootSocket } as const;

test("a malformed guide key leaves no offer receipt", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();
			const { env } = launchOf(rootLaunched, {});
			const path = `${folder}/offers.json`;

			yield* writeAgyOffers({ ...env, PI_AGY_RECEIPT_PATH: path }, "root", ["skill:a/b"]);

			const written = yield* fs.exists(path);

			expect(written).toBe(false);
		}),
	));

test.each(["pi-root", "pi-worker", "pi-read-only"] as const)(
	"agy acp starts as %s on the isolated gemini dir without permission prompts, with the skill mask and its log file",
	(agent) => {
		expect(launchOf({ agent, controlSocket: workerSocket }, {}).args).toEqual([
			"acp",
			"--gemini-dir",
			"/cache/pi-agent/agy/gemini",
			"--dangerously-skip-permissions",
			"--agent",
			agent,
			"--add-dir",
			"/cache/pi-agent/agy/skill-mask",
			"--log-file",
			"/state/delegates/d1.agy.log",
		]);
	},
);

test.each(["/fake/sbin:/fake/bin:/pi/agent/bin", "/fake/sbin:/pi/agent/bin/:/fake/bin"])(
	"a PATH of %s that holds the bin folder behind system folders gets it first, once",
	(path) => {
		expect(launchOf(rootLaunched, { PATH: path }).env["PATH"]).toBe("/pi/agent/bin:/fake/sbin:/fake/bin");
	},
);

test("with no PATH to inherit, PATH is the bin folder alone", () => {
	expect(launchOf(rootLaunched, {}).env["PATH"]).toBe("/pi/agent/bin");
});

test("a root's agy gets the root role and its own Pi's socket and keeps no ANTIGRAVITY_ variable", () => {
	const { env } = launchOf(rootLaunched, { ...inherited, [PI_OWNED_WORK_SOCK]: "/tmp/stale.sock" });

	expect({ env, inAgy: agySessionInAgy(env) }).toEqual({
		env: {
			HOME: "/home/u",
			HC_TERMINAL_ID: "t5",
			...agyRoot,
			...correlation(env),
			PATH: "/pi/agent/bin:/usr/bin:/bin",
		},
		inAgy: root,
	});
});

test("a root's agy log sits beside its pi session file, and an unsaved session's in the agy cache", () => {
	expect([
		rootLogOf({ sessionFile: Option.some("/s/--repo--/2026-12-10_r1.jsonl"), sessionId: "r1", cacheHome: "/c" }),
		rootLogOf({ sessionFile: Option.none(), sessionId: "r2", cacheHome: "/c" }),
	]).toEqual(["/s/--repo--/r1.agy.log", "/c/pi-agent/agy/root/r2.agy.log"]);
});
