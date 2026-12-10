import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import {
	PI_OWNED_WORK_AGY_AGENT,
	PI_OWNED_WORK_AGY_LOG,
	PI_OWNED_WORK_BRIEF,
	acpLaunch,
	agyLogOf,
	geminiDirOf,
	leafSessionOf,
} from "./index.ts";

const log = agyLogOf({ dir: "/state/delegates", id: "d1" });

test.each(["pi-leaf", "pi-read-only"] as const)("a leaf on %s is an ACP leaf with its agent and log file", (agent) => {
	const env = { PI_OWNED_WORK_ROLE: "leaf", [PI_OWNED_WORK_AGY_AGENT]: agent, [PI_OWNED_WORK_AGY_LOG]: log };

	expect(leafSessionOf(env)).toEqual(Option.some({ agent, logFile: "/state/delegates/d1.agy.log" }));
});

const agyVariables = { [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf", [PI_OWNED_WORK_AGY_LOG]: log };

test.each([
	{ name: "the root, which has no role", env: {} },
	{ name: "the root, even with agy's variables", env: agyVariables },
	{ name: "an owner", env: { PI_OWNED_WORK_ROLE: "owner" } },
	{ name: "an owner with agy's variables", env: { PI_OWNED_WORK_ROLE: "owner", ...agyVariables } },
	{ name: "a leaf on another model, which has no agy variables", env: { PI_OWNED_WORK_ROLE: "leaf" } },
	{
		name: "a leaf without a log file",
		env: { PI_OWNED_WORK_ROLE: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf" },
	},
	{
		name: "a leaf with an empty log file",
		env: { PI_OWNED_WORK_ROLE: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf", [PI_OWNED_WORK_AGY_LOG]: "" },
	},
	{
		name: "a leaf on the old root agent",
		env: { PI_OWNED_WORK_ROLE: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-root", [PI_OWNED_WORK_AGY_LOG]: log },
	},
])("$name is no ACP leaf", ({ env }) => {
	expect(leafSessionOf(env)).toEqual(Option.none());
});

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

const launchOf = (agent: "pi-leaf" | "pi-read-only", env: Readonly<Record<string, string | undefined>>) =>
	acpLaunch({
		session: { agent, logFile: log },
		geminiDir,
		skillMask: "/cache/pi-agent/agy/skill-mask",
		binDir: "/pi/agent/bin",
		env,
	});

test.each(["pi-leaf", "pi-read-only"] as const)(
	"a leaf starts agy acp as %s on the isolated gemini dir without permission prompts, with the skill mask and its log file",
	(agent) => {
		expect(launchOf(agent, leafEnv).args).toEqual([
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

test("a leaf's agy keeps its role, brief and terminal, drops agy's own variables and unset ones, and finds the bin folder first on PATH", () => {
	const { env } = launchOf("pi-leaf", leafEnv);

	expect({
		kept: [env["PI_OWNED_WORK_ROLE"], env[PI_OWNED_WORK_BRIEF], env["HC_TERMINAL_ID"], env["HOME"]],
		dropped: Arr.filter(Rec.keys(env), (key) => Str.startsWith("ANTIGRAVITY_")(key) || key === "EDITOR"),
		path: env["PATH"],
	}).toEqual({
		kept: ["leaf", "/state/delegates/d1.brief.json", "t5", "/home/u"],
		dropped: [],
		path: "/pi/agent/bin:/usr/bin:/bin",
	});
});

test("with no PATH to inherit, a leaf's PATH is the bin folder alone", () => {
	expect(launchOf("pi-leaf", {}).env["PATH"]).toBe("/pi/agent/bin");
});
