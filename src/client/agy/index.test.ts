import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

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
} from "./index.ts";

const log = agyLogOf({ dir: "/state/delegates", id: "d1" });

const root = Option.some(AgySession.cases.Root.make({}));

const leafLevel = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "leaf" };

test.each(["pi-leaf", "pi-read-only"] as const)(
	"a leaf on %s is an ACP leaf with its agent and log file, in pi and in agy",
	(agent) => {
		const env = { ...leafLevel, [PI_OWNED_WORK_AGY_AGENT]: agent, [PI_OWNED_WORK_AGY_LOG]: log };
		const leaf = Option.some(AgySession.cases.Leaf.make({ agent, logFile: "/state/delegates/d1.agy.log" }));

		expect([agySessionInPi(env), agySessionInAgy(env)]).toEqual([leaf, leaf]);
	},
);

const agyVariables = { [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf", [PI_OWNED_WORK_AGY_LOG]: log };

const agyRoot = { PI_OWNED_WORK_ROLE: "root", [PI_OWNED_WORK_SOCK]: "/run/user/1000/pi-ow-42.sock" };

const owner = { PI_OWNED_WORK_LEVEL: "2", PI_OWNED_WORK_ROLE: "owner", PI_OWNED_WORK_SLICE: "s" };

const acpOwner = { ...owner, [PI_OWNED_WORK_AGY_AGENT]: "pi-owner", [PI_OWNED_WORK_AGY_LOG]: log };

const ownerSession = Option.some(AgySession.cases.Owner.make({ logFile: "/state/delegates/d1.agy.log" }));

const ownerSocket = { [PI_OWNED_WORK_SOCK]: "/run/user/1000/pi-ow-43.sock" };

test.each([
	{ name: "the root, which has no level and no role", env: {}, inPi: root, inAgy: Option.none() },
	{ name: "the root, even with agy's variables", env: agyVariables, inPi: root, inAgy: Option.none() },
	{ name: "the root agy that pi started", env: agyRoot, inPi: root, inAgy: root },
	{
		name: "a pi that an agy root's run_command starts, with the root's role and socket",
		env: { PI_OWNED_WORK_ROLE: "root", [PI_OWNED_WORK_SOCK]: "/x" },
		inPi: root,
		inAgy: root,
	},
	{
		name: "the root agy that pi started, with a stale leaf's variables",
		env: { ...agyRoot, ...agyVariables },
		inPi: root,
		inAgy: root,
	},
	{
		name: "an agy stamped root with no control socket",
		env: { PI_OWNED_WORK_ROLE: "root" },
		inPi: root,
		inAgy: Option.none(),
	},
	{
		name: "an agy stamped root with an empty control socket",
		env: { ...agyRoot, [PI_OWNED_WORK_SOCK]: "" },
		inPi: root,
		inAgy: Option.none(),
	},
	{
		name: "an agy stamped root with a blank control socket",
		env: { ...agyRoot, [PI_OWNED_WORK_SOCK]: "   " },
		inPi: root,
		inAgy: Option.none(),
	},
	{
		name: "an agy with a control socket and no role",
		env: { [PI_OWNED_WORK_SOCK]: "/run/user/1000/pi-ow-42.sock" },
		inPi: root,
		inAgy: Option.none(),
	},
	{
		name: "an agy stamped root with a level",
		env: { ...agyRoot, [PI_OWNED_WORK_SOCK]: "/x", PI_OWNED_WORK_LEVEL: "2" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "a pi with a level and no role",
		env: { PI_OWNED_WORK_LEVEL: "2" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{ name: "an owner", env: owner, inPi: Option.none(), inAgy: Option.none() },
	{
		name: "an owner with agy's variables",
		env: { ...owner, ...agyVariables },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{ name: "an ACP owner's pi", env: acpOwner, inPi: ownerSession, inAgy: Option.none() },
	{
		name: "an ACP owner's agy, stamped with its pi's control socket",
		env: { ...acpOwner, ...ownerSocket },
		inPi: ownerSession,
		inAgy: ownerSession,
	},
	{
		name: "an ACP owner with a blank control socket",
		env: { ...acpOwner, [PI_OWNED_WORK_SOCK]: "  " },
		inPi: ownerSession,
		inAgy: Option.none(),
	},
	{
		name: "an ACP owner with an empty level",
		env: { ...acpOwner, ...ownerSocket, PI_OWNED_WORK_LEVEL: "" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "an ACP owner with no level",
		env: { ...acpOwner, ...ownerSocket, PI_OWNED_WORK_LEVEL: undefined },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "an ACP owner without a log file",
		env: { ...acpOwner, ...ownerSocket, [PI_OWNED_WORK_AGY_LOG]: "" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "a leaf on the owner agent",
		env: { ...leafLevel, ...ownerSocket, [PI_OWNED_WORK_AGY_AGENT]: "pi-owner", [PI_OWNED_WORK_AGY_LOG]: log },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{ name: "a leaf on another model", env: leafLevel, inPi: Option.none(), inAgy: Option.none() },
	{
		name: "a leaf without a log file",
		env: { ...leafLevel, [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "a leaf with an empty log file",
		env: { ...leafLevel, [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf", [PI_OWNED_WORK_AGY_LOG]: "" },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
	{
		name: "a leaf on the root agent",
		env: { ...leafLevel, [PI_OWNED_WORK_AGY_AGENT]: "pi-root", [PI_OWNED_WORK_AGY_LOG]: log },
		inPi: Option.none(),
		inAgy: Option.none(),
	},
])("$name decodes as its agy session in pi and in agy", ({ env, inPi, inAgy }) => {
	expect({ inPi: agySessionInPi(env), inAgy: agySessionInAgy(env) }).toEqual({ inPi, inAgy });
});

const strayWorkerEnvs: ReadonlyArray<Readonly<Record<string, string>>> = [
	{ PI_OWNED_WORK_ROLE: "leaf" },
	{ PI_OWNED_WORK_ROLE: "owner" },
	{ PI_OWNED_WORK_ROLE: "" },
	{ PI_OWNED_WORK_SLICE: "s" },
	{ [PI_OWNED_WORK_BRIEF]: "/b" },
	{ PI_OWNED_WORK_PUBLISH: "1" },
];

test.each(strayWorkerEnvs)("a pi with no level and %o is no agy session, in pi or in agy", (env) => {
	expect({ inPi: agySessionInPi(env), inAgy: agySessionInAgy(env) }).toEqual({
		inPi: Option.none(),
		inAgy: Option.none(),
	});
});

test.each([{ PI_OWNED_WORK_SLICE: "s" }, { [PI_OWNED_WORK_BRIEF]: "/b" }, { PI_OWNED_WORK_PUBLISH: "1" }] as const)(
	"a root env with a stray worker marker %o is no agy session, in pi or in agy",
	(marker) => {
		const env = { ...agyRoot, ...marker };

		expect({ inPi: agySessionInPi(env), inAgy: agySessionInAgy(env) }).toEqual({
			inPi: Option.none(),
			inAgy: Option.none(),
		});
	},
);

const leafEnv = {
	HOME: "/home/u",
	PATH: "/usr/bin:/bin",
	EDITOR: undefined,
	HC_TERMINAL_ID: "t5",
	ANTIGRAVITY_AGENT: "1",
	ANTIGRAVITY_CONVERSATION_ID: "c1",
	PI_OWNED_WORK_ROLE: "leaf",
	[PI_OWNED_WORK_BRIEF]: "/state/delegates/d1.brief.json",
	[PI_OWNED_WORK_AGY_AGENT]: "pi-leaf",
	[PI_OWNED_WORK_AGY_LOG]: log,
};

const geminiDir = geminiDirOf("/cache");

type Launched = Parameters<typeof acpLaunch>[0]["launched"];

const rootSocket = "/run/user/1000/pi-ow-42.sock";

const rootLaunched: Launched = { agent: "pi-root", controlSocket: rootSocket };

const launchOf = (launched: Launched, env: Readonly<Record<string, string | undefined>>) =>
	acpLaunch({
		launched,
		logFile: log,
		geminiDir,
		skillMask: "/cache/pi-agent/agy/skill-mask",
		binDir: "/pi/agent/bin",
		env,
	});

const ownerLaunched: Launched = { agent: "pi-owner", controlSocket: ownerSocket[PI_OWNED_WORK_SOCK] };

test.each([
	rootLaunched,
	ownerLaunched,
	{ agent: "pi-leaf" },
	{ agent: "pi-read-only" },
] satisfies ReadonlyArray<Launched>)(
	"agy acp starts as $agent on the isolated gemini dir without permission prompts, with the skill mask and its log file",
	(launched) => {
		expect(launchOf(launched, leafEnv).args).toEqual([
			"acp",
			"--gemini-dir",
			"/cache/pi-agent/agy/gemini",
			"--dangerously-skip-permissions",
			"--agent",
			launched.agent,
			"--add-dir",
			"/cache/pi-agent/agy/skill-mask",
			"--log-file",
			"/state/delegates/d1.agy.log",
		]);
	},
);

test("a leaf's agy keeps its role, brief and terminal, drops agy's own variables, unset ones and its pi's control socket, and finds the bin folder first on PATH", () => {
	const { env } = launchOf({ agent: "pi-leaf" }, { ...leafEnv, [PI_OWNED_WORK_SOCK]: rootSocket });

	expect({
		kept: [env["PI_OWNED_WORK_ROLE"], env[PI_OWNED_WORK_BRIEF], env["HC_TERMINAL_ID"], env["HOME"]],
		dropped: Arr.filter(
			Rec.keys(env),
			(key) => Str.startsWith("ANTIGRAVITY_")(key) || key === "EDITOR" || key === PI_OWNED_WORK_SOCK,
		),
		path: env["PATH"],
	}).toEqual({
		kept: ["leaf", "/state/delegates/d1.brief.json", "t5", "/home/u"],
		dropped: [],
		path: "/pi/agent/bin:/usr/bin:/bin",
	});
});

test.each(["/fake/sbin:/fake/bin:/pi/agent/bin", "/fake/sbin:/pi/agent/bin/:/fake/bin"])(
	"a PATH of %s that holds the bin folder behind system folders gets it first, once",
	(path) => {
		expect(launchOf({ agent: "pi-leaf" }, { PATH: path }).env["PATH"]).toBe("/pi/agent/bin:/fake/sbin:/fake/bin");
	},
);

test("with no PATH to inherit, a leaf's PATH is the bin folder alone", () => {
	expect(launchOf({ agent: "pi-leaf" }, {}).env["PATH"]).toBe("/pi/agent/bin");
});

test("a root's agy is stamped PI_OWNED_WORK_ROLE=root and its pi's control socket, which agy-hook decodes as the root, and keeps no ANTIGRAVITY_ variable", () => {
	const inherited = {
		HOME: "/home/u",
		PATH: "/usr/bin",
		ANTIGRAVITY_AGENT: "1",
		[PI_OWNED_WORK_SOCK]: "/tmp/stale.sock",
	};

	const { env } = launchOf(rootLaunched, inherited);

	expect({ env, inAgy: agySessionInAgy(env) }).toEqual({
		env: {
			HOME: "/home/u",
			PI_OWNED_WORK_ROLE: "root",
			[PI_OWNED_WORK_SOCK]: rootSocket,
			PATH: "/pi/agent/bin:/usr/bin",
		},
		inAgy: root,
	});
});

test("an ACP owner's agy is stamped PI_OWNED_WORK_ROLE=owner and its own pi's control socket in place of an inherited one, keeps its level, agent, log and brief, and decodes as the owner in agy", () => {
	const inherited = {
		...acpOwner,
		HOME: "/home/u",
		PATH: "/usr/bin",
		ANTIGRAVITY_CONVERSATION_ID: "c1",
		[PI_OWNED_WORK_BRIEF]: "/state/delegates/d1.brief.json",
		[PI_OWNED_WORK_SOCK]: rootSocket,
	};

	const { env } = launchOf(ownerLaunched, inherited);

	expect({ env, inAgy: agySessionInAgy(env) }).toEqual({
		env: {
			...acpOwner,
			HOME: "/home/u",
			[PI_OWNED_WORK_BRIEF]: "/state/delegates/d1.brief.json",
			PI_OWNED_WORK_ROLE: "owner",
			...ownerSocket,
			PATH: "/pi/agent/bin:/usr/bin",
		},
		inAgy: ownerSession,
	});
});

test("a root's agy log sits beside its pi session file, and an unsaved session's in the agy cache", () => {
	expect([
		rootLogOf({ sessionFile: Option.some("/s/--repo--/2026-12-10_r1.jsonl"), sessionId: "r1", cacheHome: "/c" }),
		rootLogOf({ sessionFile: Option.none(), sessionId: "r2", cacheHome: "/c" }),
	]).toEqual(["/s/--repo--/r1.agy.log", "/c/pi-agent/agy/root/r2.agy.log"]);
});
