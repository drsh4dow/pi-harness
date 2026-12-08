import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import {
	agentTools,
	isHarnessSession,
	launchArgs,
	PI_OWNED_WORK_BRIEF,
	PI_OWNED_WORK_ROLE,
	printOutputOf,
	printRun,
	rootSessionEnv,
	sessionRole,
	sessionSettings,
} from "./index.ts";

test("the agents' tools hold run_command, none of agy's six subagent tools, and one name for reading a file", () => {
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

test("a root session's env marks a root harness session, drops the caller's owned-work variables and puts the bin folder first on PATH", () => {
	const env: Readonly<Record<string, string>> = rootSessionEnv({
		binDir: "/pi/agent/bin",
		env: {
			HOME: "/home/u",
			PATH: "/usr/bin:/bin",
			EDITOR: undefined,
			PI_HARNESS_AGY: "0",
			PI_OWNED_WORK_ROLE: "leaf",
			PI_OWNED_WORK_LEVEL: "3",
			PI_OWNED_WORK_SLICE: "review",
			[PI_OWNED_WORK_BRIEF]: "/state/briefs/review.json",
		},
	});

	expect(env).toEqual({
		HOME: "/home/u",
		PATH: "/pi/agent/bin:/usr/bin:/bin",
		PI_HARNESS_AGY: "1",
		PI_OWNED_WORK_ROLE: "root",
	});
});

test("with no PATH to inherit, a root session's PATH is the bin folder alone", () => {
	expect(rootSessionEnv({ binDir: "/pi/agent/bin", env: {} }).PATH).toBe("/pi/agent/bin");
});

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
	{
		name: "a session that writes anywhere is denied nothing",
		writes: "anywhere" as const,
		deny: [],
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

const scratch = scratchFolder("agy-print-run");

const fakeAgy = `#!/bin/sh
printf '%s\\0' "$@" > "\${0%/*}/args"
printf '{"event":"init","conversation_id":"c2"}\\n{"event":"result"}\\n'
exit 3
`;

const stdout = '{"event":"init","conversation_id":"c2"}\n{"event":"result"}\n';

const message = `Review it's "quoted" diff.\nThen answer.`;

const printed = (world: string, conversation: Option.Option<string>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const dir = `${world}/a dir`;
		const settings = sessionSettings({ workspace: "/work/repo", writes: "none" });
		const output = printOutputOf({ dir, id: "d1" });

		yield* fs.makeDirectory(dir, { recursive: true });
		yield* fs.makeDirectory(`${world}/bin`);
		yield* fs.writeFileString(`${world}/bin/agy`, fakeAgy, { mode: 0o755 });
		yield* fs.writeFileString(`${dir}/d1.message`, `${message}\n`);

		const argv = printRun({
			model: "gemini-4-neon-xhigh",
			settings,
			conversation,
			prompt: `${dir}/d1.message`,
			output,
		});

		const run = Bun.spawn([...argv], { env: { PATH: `${world}/bin:${Bun.env["PATH"] ?? ""}` }, stdout: "pipe" });

		const { code, shown } = yield* Effect.all({
			code: Effect.promise(() => run.exited),
			shown: Effect.promise(() => new Response(run.stdout).text()),
		});

		const args = yield* fs.readFileString(`${world}/bin/args`);

		return {
			code,
			shown,
			output,
			teed: yield* fs.readFileString(output),
			args: Arr.dropRight(Str.split(args, "\0"), 1),
			flags: launchArgs({ agent: "pi-leaf", settings, args: [] }),
		};
	});

test.each([
	{ name: "a fresh run passes no conversation", world: "fresh", conversation: Option.none<string>(), resumed: [] },
	{
		name: "a continued run resumes its conversation",
		world: "resumed",
		conversation: Option.some("c1"),
		resumed: ["--conversation", "c1"],
	},
])(
	"a print run gives agy every flag before -p and the prompt file's text, tees its stdout to the output file, and exits with agy's code: $name",
	({ world, conversation, resumed }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { flags, ...got } = yield* printed(`${scratch}/${world}`, conversation);

				expect(got).toEqual({
					code: 3,
					shown: stdout,
					output: `${scratch}/${world}/a dir/d1.agy.json`,
					teed: stdout,
					args: [
						"--model",
						"gemini-4-neon-xhigh",
						...flags,
						...resumed,
						"--output-format",
						"stream-json",
						"-p",
						message,
					],
				});
			}).pipe(Effect.provide(NodeServices.layer)),
		),
);
