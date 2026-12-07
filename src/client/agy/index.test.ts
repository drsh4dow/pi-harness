import { expect, test } from "bun:test";

import * as Arr from "effect/Array";

import { agentTools, isHarnessSession, launchArgs, nativeSubagentTools, sessionSettings } from "./index.ts";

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
	{
		name: "a session that writes outside its workspace only is denied write_file and edit_file under the workspace",
		writes: "outside-workspace" as const,
		deny: ["write_file(/work/repo/**)", "edit_file(/work/repo/**)"],
	},
	{
		name: "a session that writes nothing is denied write_file and edit_file everywhere",
		writes: "none" as const,
		deny: ["write_file(*)", "edit_file(*)"],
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
		String.raw`{"enableTerminalSandbox":false,"trustedWorkspaces":["/work/a \"quoted\" repo"],"permissions":{"deny":["write_file(*)","edit_file(*)"]}}`,
		"--output-format",
		"stream-json",
		"-p",
		"review it",
	]);
});
