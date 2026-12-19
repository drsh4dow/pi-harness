import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { listen } from "#src/client/control-socket/socket.ts";
import { ControlRequest, type ControlTool } from "#src/client/control-socket/wire.ts";
import { owUsage } from "./argv.ts";
import { ow } from "./index.ts";

const scratch = scratchFolder("ow-cli");

const sockets = { made: 0 };

const runtimeWith = (stdin: string) => {
	const typed = Stdio.layerTest({ stdin: Stream.make(new TextEncoder().encode(stdin)) });
	const files = Layer.provideMerge(briefSourcesLayer, NodeServices.layer);

	return ManagedRuntime.make(Layer.mergeAll(files, typed));
};

const noStdin = runtimeWith("");

const piAnswering = (reply: string) =>
	Effect.gen(function* () {
		const path = `${scratch}/${String((sockets.made += 1))}/pi.sock`;
		const lines: Array<typeof ControlRequest.Type> = [];

		yield* listen({
			path,
			handle: (line) =>
				Schema.decodeEffect(ControlRequest)(line).pipe(
					Effect.orDie,
					Effect.map((asked) => {
						lines.push(asked);

						return reply;
					}),
				),
		});

		return { path, lines };
	});

interface Outcome {
	readonly report: Effect.Success<ReturnType<typeof ow>>;
	readonly sent: Array<typeof ControlRequest.Type>;
}

const handle = '{"isError":false,"details":{"ref":"watch-1"}}';

const sentBy = (argv: ReadonlyArray<string>, runtime = noStdin, reply = handle): Effect.Effect<Outcome> => {
	const asking = Effect.gen(function* () {
		const pi = yield* piAnswering(reply);
		const report = yield* ow({ argv, env: { PI_OWNED_WORK_SOCK: pi.path }, cwd: scratch });

		return { report, sent: pi.lines };
	});

	return Effect.promise(() => runtime.runPromise(Effect.scoped(asking)));
};

const asked = (tool: ControlTool, params: Readonly<Record<string, Schema.Json>>): Outcome => ({
	report: { stdout: '{"ref":"watch-1"}', stderr: "", exitCode: 0 },
	sent: [{ tool, params, cwd: scratch }],
});

const calls = [
	{
		name: "a watch passes one word after -- as the command, verbatim",
		argv: ["watch", "--name", "unit tests", "--", "bun test 'a b' | tee /tmp/t.log"],
		sent: asked("watch", { name: "unit tests", command: "bun test 'a b' | tee /tmp/t.log" }),
	},
	{
		name: "a watch shell-quotes and joins several words after --, and reads its deadline as seconds",
		argv: ["watch", "--deadline", "90", "--name", "tests", "--", "bun", "test", "it's here", "--bail", "a=b"],
		sent: asked("watch", { name: "tests", command: String.raw`bun test 'it'\''s here' --bail a=b`, deadline: 90 }),
	},
	{
		name: "a watch keeps -h after -- in its command",
		argv: ["watch", "--name", "grep", "--", "grep", "-h", "x"],
		sent: asked("watch", { name: "grep", command: "grep -h x" }),
	},
	{
		name: "a serve takes its ready text",
		argv: ["serve", "--name", "dev server", "--ready", "listening on", "--", "bun", "run", "dev"],
		sent: asked("serve", { name: "dev server", ready: "listening on", command: "bun run dev" }),
	},
	{
		name: "a delegate maps each kebab-case flag onto the delegate tool's parameter of that name",
		argv: [
			"delegate",
			"--name",
			"fix a",
			"--model",
			"opus",
			"--thinking",
			"medium",
			"--fast",
			"true",
			"--message",
			"Do it.",
			"--cwd",
			"../wt",
			"--instructions-file",
			"~/i.md",
			"--group",
			"fixes",
		],
		sent: asked("delegate", {
			name: "fix a",
			model: "opus",
			thinking: "medium",
			fast: true,
			message: "Do it.",
			cwd: "../wt",
			instructionsFile: "~/i.md",
			group: "fixes",
		}),
	},
	{
		name: "a worker can opt out of fast mode",
		argv: ["delegate", "--name", "slow", "--fast", "false"],
		sent: asked("delegate", { name: "slow", fast: false }),
	},
	{
		name: "a continuation names the delegate it continues",
		argv: ["delegate", "--continues", "delegate-3", "--message", "Again.", "--group", "fixes"],
		sent: asked("delegate", { continues: "delegate-3", message: "Again.", group: "fixes" }),
	},
	{
		name: "a group names its members",
		argv: ["group", "--name", "eval", "a", "b"],
		sent: asked("group", { name: "eval", of: [{ ref: "a" }, { ref: "b" }] }),
	},
	{
		name: "a cancel names its refs",
		argv: ["cancel", "a", "b"],
		sent: asked("cancel", { of: [{ ref: "a" }, { ref: "b" }] }),
	},
	{ name: "a bare wait gives up after 5 seconds", argv: ["wait"], sent: asked("wait", { timeout: 5 }) },
	{
		name: "a wait takes refs and a timeout in any order",
		argv: ["wait", "a", "--timeout", "30", "b"],
		sent: asked("wait", { of: [{ ref: "a" }, { ref: "b" }], timeout: 30 }),
	},
	{ name: "ls takes nothing", argv: ["ls"], sent: asked("ls", {}) },
];

test.each(calls)("$name", ({ argv, sent }) =>
	Effect.gen(function* () {
		const outcome = yield* sentBy(argv);

		expect(outcome).toEqual(sent);
	}).pipe(Effect.runPromise),
);

test("--message-file - reads the message from stdin, and a relative --message-file reads it from the caller's folder", () =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		yield* fs.writeFileString(`${scratch}/brief.md`, "From a file.\n");

		const fromStdin = yield* sentBy(
			["delegate", "--continues", "delegate-3", "--message-file", "-"],
			runtimeWith("From stdin.\n"),
		);

		const fromFile = yield* sentBy(["delegate", "--continues", "delegate-3", "--message-file", "brief.md"]);

		expect({ fromStdin, fromFile }).toEqual({
			fromStdin: asked("delegate", { continues: "delegate-3", message: "From stdin.\n" }),
			fromFile: asked("delegate", { continues: "delegate-3", message: "From a file.\n" }),
		});
	}).pipe(noStdin.runPromise));

const usageErrors = [
	{ argv: [], why: "give a command" },
	{ argv: ["select_work", "--mode", "start"], why: "give a --folder" },
	{ argv: ["select_work", "--folder", "ledger/export"], why: "give --mode start or resume" },
	{ argv: ["select_work", "--folder", "ledger/export", "--mode", "open"], why: "give --mode start or resume" },
	{ argv: ["spawn"], why: "spawn is not an ow command" },
	{ argv: ["watch", "--name", "x"], why: "give the command after --" },
	{ argv: ["watch", "--name", "x", "--"], why: "give the command after --" },
	{ argv: ["watch", "--", "bun", "test"], why: "give a --name" },
	{
		argv: ["watch", "--name", "x", "--deadline", "soon", "--", "y"],
		why: "--deadline takes a number of seconds, not soon",
	},
	{ argv: ["watch", "--name", "x", "--ready", "up", "--", "y"], why: "--ready is not a flag" },
	{ argv: ["serve", "--name", "x", "stray", "--", "y"], why: "stray is not a flag" },
	{
		argv: ["delegate", "--message", "a", "--message-file", "b"],
		why: "give the message with --message or --message-file, not both",
	},
	{ argv: ["delegate", "--name", "a", "--name", "b"], why: "--name is given twice" },
	{ argv: ["delegate", "--fast", "yes"], why: "--fast takes true or false" },
	{ argv: ["delegate", "stray"], why: "stray is not a flag" },
	{ argv: ["delegate", "--allow-publish"], why: "--allow-publish is not a flag" },
	{ argv: ["delegate", "--reviews", "7"], why: "--reviews is not a flag" },
	{ argv: ["group", "a"], why: "give a --name" },
	{ argv: ["group", "--name", "eval"], why: "give at least one ref" },
	{ argv: ["cancel"], why: "give at least one ref" },
	{ argv: ["cancel", "--name", "x", "a"], why: "--name is not a flag" },
	{ argv: ["wait", "--timeout"], why: "--timeout needs a value" },
	{ argv: ["ls", "a"], why: "a is not a flag" },
];

test.each(usageErrors)("ow $argv prints the usage and exits 2, sending nothing: $why", ({ argv, why }) =>
	Effect.gen(function* () {
		const outcome = yield* sentBy(argv);

		expect(outcome).toEqual({ report: { stdout: "", stderr: `${owUsage}\now: ${why}`, exitCode: 2 }, sent: [] });
	}).pipe(Effect.runPromise),
);

test.each([{ argv: ["--help"] }, { argv: ["-h"] }, { argv: ["watch", "--help"] }])(
	"ow $argv prints the usage and exits 0",
	({ argv }) =>
		Effect.gen(function* () {
			const outcome = yield* sentBy(argv);

			expect(outcome).toEqual({ report: { stdout: owUsage, stderr: "", exitCode: 0 }, sent: [] });
		}).pipe(Effect.runPromise),
);

test("ow's usage offers no publish grant or reviews flag", () => {
	expect(owUsage).not.toContain("allow-publish");
	expect(owUsage).not.toContain("--reviews");
});

test("ow prints an error reply's details and exits 1", () =>
	Effect.gen(function* () {
		const refusal = '{"isError":true,"details":{"error":"UnknownRef","message":"no work a"}}';
		const { report } = yield* sentBy(["cancel", "a"], noStdin, refusal);

		expect(report).toEqual({ stdout: '{"error":"UnknownRef","message":"no work a"}', stderr: "", exitCode: 1 });
	}).pipe(Effect.runPromise));

test("ow exits 1 with its reason when PI_OWNED_WORK_SOCK is unset or empty, or nothing listens there", () =>
	Effect.gen(function* () {
		const nowhere = `${scratch}/nowhere.sock`;
		const unset = "ow: PI_OWNED_WORK_SOCK is unset; ow works only inside a Pi session running on Antigravity";
		const noVariable = yield* ow({ argv: ["ls"], env: {}, cwd: scratch });
		const empty = yield* ow({ argv: ["ls"], env: { PI_OWNED_WORK_SOCK: "" }, cwd: scratch });
		const unreachable = yield* ow({ argv: ["ls"], env: { PI_OWNED_WORK_SOCK: nowhere }, cwd: scratch });
		const reachedFor = Str.startsWith(`ow: cannot reach pi at ${nowhere}: `)(unreachable.stderr);

		expect({ noVariable, empty, unreachable: { ...unreachable, stderr: reachedFor } }).toEqual({
			noVariable: { stdout: "", stderr: unset, exitCode: 1 },
			empty: { stdout: "", stderr: unset, exitCode: 1 },
			unreachable: { stdout: "", stderr: true, exitCode: 1 },
		});
	}).pipe(noStdin.runPromise));
