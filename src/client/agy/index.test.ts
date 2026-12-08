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
	PI_OWNED_WORK_BRIEF,
	PI_OWNED_WORK_ROLE,
	printOutputOf,
	printRun,
	rootSessionEnv,
	runsUnderAgy,
	sessionRole,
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
	{ name: "1 is agy's own mark on a process it started", env: { ANTIGRAVITY_AGENT: "1" }, underAgy: true },
	{ name: "no mark is a process outside agy", env: {}, underAgy: false },
	{ name: "any other value is a process outside agy", env: { ANTIGRAVITY_AGENT: "true" }, underAgy: false },
])("ANTIGRAVITY_AGENT: $name", ({ env, underAgy }) => {
	expect(runsUnderAgy(env)).toBe(underAgy);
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

test("a root session's env drops the caller's owned-work variables, sets the root role and puts the bin folder first on PATH", () => {
	const env: Readonly<Record<string, string>> = rootSessionEnv({
		binDir: "/pi/agent/bin",
		env: {
			HOME: "/home/u",
			PATH: "/usr/bin:/bin",
			EDITOR: undefined,
			PI_OWNED_WORK_ROLE: "leaf",
			PI_OWNED_WORK_LEVEL: "3",
			PI_OWNED_WORK_SLICE: "review",
			[PI_OWNED_WORK_BRIEF]: "/state/briefs/review.json",
		},
	});

	expect(env).toEqual({
		HOME: "/home/u",
		PATH: "/pi/agent/bin:/usr/bin:/bin",
		PI_OWNED_WORK_ROLE: "root",
	});
});

test("with no PATH to inherit, a root session's PATH is the bin folder alone", () => {
	expect(rootSessionEnv({ binDir: "/pi/agent/bin", env: {} }).PATH).toBe("/pi/agent/bin");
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
		const output = printOutputOf({ dir, id: "d1" });

		yield* fs.makeDirectory(dir, { recursive: true });
		yield* fs.makeDirectory(`${world}/bin`);
		yield* fs.writeFileString(`${world}/bin/agy`, fakeAgy, { mode: 0o755 });
		yield* fs.writeFileString(`${dir}/d1.message`, `${message}\n`);

		const argv = printRun({
			model: "gemini-4-neon-xhigh",
			agent: "pi-read-only",
			skillMask: `${world}/skill mask`,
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
	"a print run gives agy its model, agent and skill mask and no other launch flag before -p and the prompt file's text, tees its stdout to the output file, and exits with agy's code: $name",
	({ world, conversation, resumed }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const got = yield* printed(`${scratch}/${world}`, conversation);

				expect(got).toEqual({
					code: 3,
					shown: stdout,
					output: `${scratch}/${world}/a dir/d1.agy.json`,
					teed: stdout,
					args: [
						"--model",
						"gemini-4-neon-xhigh",
						"--agent",
						"pi-read-only",
						"--add-dir",
						`${scratch}/${world}/skill mask`,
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
