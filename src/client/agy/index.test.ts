import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import {
	acpLaunch,
	agentTools,
	agyLogOf,
	HarnessSession,
	harnessSessionOf,
	hostOf,
	PI_OWNED_WORK_AGY_AGENT,
	PI_OWNED_WORK_AGY_LOG,
	PI_OWNED_WORK_BRIEF,
	PI_OWNED_WORK_ROLE,
	PI_OWNED_WORK_SOCK,
	sessionRole,
} from "./index.ts";

test("the agents' tools hold run_command, none of agy's six subagent tools, no schedule, and one name for reading a file", () => {
	const listed: ReadonlyArray<string> = agentTools;

	const nativeSubagentTools = [
		"invoke_subagent",
		"define_subagent",
		"manage_subagents",
		"send_message",
		"swarm",
		"run_workflow",
	];

	expect({
		native: Arr.intersection(listed, nativeSubagentTools),
		runs: listed.includes("run_command"),
		schedules: listed.includes("schedule"),
		readers: Arr.filter(listed, (tool) => tool === "read_file" || tool === "view_file"),
	}).toEqual({ native: [], runs: true, schedules: false, readers: ["read_file"] });
});

const socket = "/run/user/1000/pi-ow-42.sock";

test.each([
	{ name: "agy's mark alone is agy outside pi", env: { ANTIGRAVITY_AGENT: "1" }, host: "agy" },
	{
		name: "agy's mark with pi's control socket is agy inside pi",
		env: { ANTIGRAVITY_AGENT: "1", [PI_OWNED_WORK_SOCK]: socket },
		host: "agy-in-pi",
	},
	{
		name: "agy's mark with an empty control socket is agy outside pi",
		env: { ANTIGRAVITY_AGENT: "1", [PI_OWNED_WORK_SOCK]: "" },
		host: "agy",
	},
	{ name: "no mark is pi", env: {}, host: "pi" },
	{ name: "a control socket without agy's mark is pi", env: { [PI_OWNED_WORK_SOCK]: socket }, host: "pi" },
	{ name: "any other mark is pi", env: { ANTIGRAVITY_AGENT: "true", [PI_OWNED_WORK_SOCK]: socket }, host: "pi" },
])("host: $name", ({ env, host }) => {
	expect(hostOf(env)).toBe(host);
});

test.each([
	{ name: "absent is a root", role: undefined, got: "root" },
	{ name: "root is a root", role: "root", got: "root" },
	{ name: "leaf is a leaf", role: "leaf", got: "leaf" },
	{ name: "empty fails to decode", role: "", got: "SchemaError" },
	{ name: "any other value fails to decode", role: "owner", got: "SchemaError" },
])("PI_OWNED_WORK_ROLE: $name", ({ role, got }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const read = yield* sessionRole({ [PI_OWNED_WORK_ROLE]: role }).pipe(
				Effect.catchTag("SchemaError", (error) => Effect.succeed(error._tag)),
			);

			expect(read).toBe(got);
		}),
	),
);

const log = agyLogOf({ dir: "/state/delegates", id: "d1" });

test.each([
	{ name: "no role is the root", env: {}, got: HarnessSession.cases.Root.make({}) },
	{
		name: "a leaf names its agent and its log file",
		env: { [PI_OWNED_WORK_ROLE]: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-read-only", [PI_OWNED_WORK_AGY_LOG]: log },
		got: HarnessSession.cases.Leaf.make({ agent: "pi-read-only", logFile: "/state/delegates/d1.agy.log" }),
	},
])("the harness session pi starts: $name", ({ env, got }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const read = yield* harnessSessionOf(env);

			expect(read).toEqual(got);
		}),
	),
);

test.each([
	{
		name: "a leaf without an agent",
		env: { [PI_OWNED_WORK_ROLE]: "leaf", [PI_OWNED_WORK_AGY_LOG]: log },
		variable: PI_OWNED_WORK_AGY_AGENT,
	},
	{
		name: "a leaf on the root's agent",
		env: { [PI_OWNED_WORK_ROLE]: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-root", [PI_OWNED_WORK_AGY_LOG]: log },
		variable: PI_OWNED_WORK_AGY_AGENT,
	},
	{
		name: "a leaf without a log file",
		env: { [PI_OWNED_WORK_ROLE]: "leaf", [PI_OWNED_WORK_AGY_AGENT]: "pi-leaf" },
		variable: PI_OWNED_WORK_AGY_LOG,
	},
])("the harness session of $name fails to decode, naming $variable", ({ env, variable }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const error = yield* Effect.flip(harnessSessionOf(env));

			expect(error._tag).toBe("SchemaError");
			expect(error.message).toContain(variable);
		}),
	),
);

const rootEnv = {
	HOME: "/home/u",
	PATH: "/usr/bin:/bin",
	EDITOR: undefined,
	HC_TERMINAL_ID: "t5",
	ANTIGRAVITY_AGENT: "1",
	ANTIGRAVITY_CONVERSATION_ID: "c1",
	[PI_OWNED_WORK_SOCK]: "/tmp/pi-ow-7.sock",
};

const leafEnv = {
	...rootEnv,
	[PI_OWNED_WORK_ROLE]: "leaf",
	[PI_OWNED_WORK_BRIEF]: "/state/delegates/d1.brief.json",
	[PI_OWNED_WORK_AGY_AGENT]: "pi-leaf",
	[PI_OWNED_WORK_AGY_LOG]: log,
};

const launchOf = (
	session: HarnessSession,
	env: Readonly<Record<string, string | undefined>>,
	open: Option.Option<string> = Option.some(socket),
) => acpLaunch({ session, skillMask: "/cache/skill-mask", binDir: "/pi/agent/bin", env, socket: open });

test("a root starts agy acp as pi-root with the skill mask, drops the caller's owned-work variables, sets the root role and control socket, and puts the bin folder first on PATH", () => {
	expect(launchOf(HarnessSession.cases.Root.make({}), rootEnv)).toEqual({
		args: ["acp", "--agent", "pi-root", "--add-dir", "/cache/skill-mask"],
		env: {
			HOME: "/home/u",
			PATH: "/pi/agent/bin:/usr/bin:/bin",
			HC_TERMINAL_ID: "t5",
			ANTIGRAVITY_AGENT: "1",
			ANTIGRAVITY_CONVERSATION_ID: "c1",
			PI_OWNED_WORK_ROLE: "root",
			PI_OWNED_WORK_SOCK: socket,
		},
	});
});

test("a root with no open control socket starts agy acp without PI_OWNED_WORK_SOCK, even one it inherits, so agy runs as agy outside pi", () => {
	const { env } = launchOf(HarnessSession.cases.Root.make({}), rootEnv, Option.none());

	expect({ sockets: Arr.filter(Rec.keys(env), (key) => key === PI_OWNED_WORK_SOCK), host: hostOf(env) }).toEqual({
		sockets: [],
		host: "agy",
	});
});

test.each(["pi-leaf", "pi-read-only"] as const)(
	"a leaf starts agy acp as %s with the skill mask and its log file, keeps its role, brief and terminal, drops agy's own variables and the owned-work socket, and puts the bin folder first on PATH",
	(agent) => {
		const { args, env } = launchOf(HarnessSession.cases.Leaf.make({ agent, logFile: log }), leafEnv);

		expect({
			args,
			kept: [env[PI_OWNED_WORK_ROLE], env[PI_OWNED_WORK_BRIEF], env["HC_TERMINAL_ID"]],
			dropped: Arr.filter(Rec.keys(env), (key) => key === PI_OWNED_WORK_SOCK || Str.startsWith("ANTIGRAVITY_")(key)),
			path: env["PATH"],
		}).toEqual({
			args: ["acp", "--agent", agent, "--add-dir", "/cache/skill-mask", "--log-file", "/state/delegates/d1.agy.log"],
			kept: ["leaf", "/state/delegates/d1.brief.json", "t5"],
			dropped: [],
			path: "/pi/agent/bin:/usr/bin:/bin",
		});
	},
);

test.each([
	{ name: "a root", session: HarnessSession.cases.Root.make({}) },
	{ name: "a leaf", session: HarnessSession.cases.Leaf.make({ agent: "pi-leaf", logFile: log }) },
])("with no PATH to inherit, $name's PATH is the bin folder alone", ({ session }) => {
	expect(launchOf(session, {}).env["PATH"]).toBe("/pi/agent/bin");
});
