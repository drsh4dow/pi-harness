import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import {
	agentTools,
	isHarnessSession,
	launchArgs,
	nativeSubagentTools,
	PI_OWNED_WORK_ROLE,
	sessionRole,
	sessionSettings,
} from "./index.ts";

test("the agents' tools hold run_command, none of agy's six subagent tools, and one name for reading a file", () => {
	const listed: ReadonlyArray<string> = agentTools;

	expect(new Set(nativeSubagentTools)).toEqual(
		new Set(["invoke_subagent", "define_subagent", "manage_subagents", "send_message", "swarm", "run_workflow"]),
	);
	expect({
		native: Arr.intersection(listed, nativeSubagentTools),
		runs: listed.includes("run_command"),
		readers: Arr.filter(listed, (tool) => tool === "read_file" || tool === "view_file"),
	}).toEqual({ native: [], runs: true, readers: ["read_file"] });
});

test.each([
	{ name: "1 marks a harness session", env: { PI_HARNESS_AGY: "1" }, harness: true },
	{ name: "no marker is a plain agy session", env: {}, harness: false },
	{ name: "any other value is a plain agy session", env: { PI_HARNESS_AGY: "true" }, harness: false },
])("PI_HARNESS_AGY: $name", ({ env, harness }) => {
	expect(isHarnessSession(env)).toBe(harness);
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

test.each([
	{
		name: "a session that writes outside its workspace only is denied write_file on the workspace",
		writes: "outside-workspace" as const,
		deny: ["write_file(/work/repo)"],
	},
	{
		name: "a session that writes nothing is denied write_file everywhere",
		writes: "none" as const,
		deny: ["write_file(*)"],
	},
])("$name, with the sandbox off and the workspace trusted", ({ writes, deny }) => {
	expect(sessionSettings({ workspace: "/work/repo", writes })).toEqual({
		enableTerminalSandbox: false,
		trustedWorkspaces: ["/work/repo"],
		permissions: { deny },
	});
});

test("the launch flags name the agent, skip permission prompts, carry the settings as JSON, and come before the caller's", () => {
	const args = launchArgs({
		agent: "pi-leaf",
		settings: sessionSettings({ workspace: '/work/a "quoted" repo', writes: "none" }),
		args: ["--output-format", "stream-json", "-p", "review it"],
	});

	expect(args).toEqual([
		"--agent",
		"pi-leaf",
		"--dangerously-skip-permissions",
		"--settings",
		String.raw`{"enableTerminalSandbox":false,"trustedWorkspaces":["/work/a \"quoted\" repo"],"permissions":{"deny":["write_file(*)"]}}`,
		"--output-format",
		"stream-json",
		"-p",
		"review it",
	]);
});
