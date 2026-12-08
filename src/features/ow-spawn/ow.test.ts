import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { listen } from "#src/client/pi/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { Asked, askedOf, ow, owUsage } from "./ow.ts";

const scratch = scratchFolder("ow-cli");

type Call = Parameters<typeof Asked.Call>[0];

const call = (tool: Call["tool"], params: Call["params"], messageFile = Option.none<string>()) =>
	Asked.Call({ tool, params, messageFile });

const help = Asked.Help({ usage: owUsage });

const calls = [
	{
		name: "a watch passes one word after -- as the command, verbatim",
		argv: ["watch", "--name", "unit tests", "--", "bun test 'a b' | tee /tmp/t.log"],
		asked: call("watch", { name: "unit tests", command: "bun test 'a b' | tee /tmp/t.log" }),
	},
	{
		name: "a watch shell-quotes and joins several words after --, and reads its deadline as seconds",
		argv: ["watch", "--deadline", "90", "--name", "tests", "--", "bun", "test", "it's here", "--bail", "a=b"],
		asked: call("watch", { name: "tests", command: String.raw`bun test 'it'\''s here' --bail a=b`, deadline: 90 }),
	},
	{
		name: "a watch keeps -h after -- in its command",
		argv: ["watch", "--name", "grep", "--", "grep", "-h", "x"],
		asked: call("watch", { name: "grep", command: "grep -h x" }),
	},
	{
		name: "a serve takes its ready text",
		argv: ["serve", "--name", "dev server", "--ready", "listening on", "--", "bun", "run", "dev"],
		asked: call("serve", { name: "dev server", ready: "listening on", command: "bun run dev" }),
	},
	{
		name: "a delegate maps each flag onto the delegate tool's parameter of that name",
		argv: [
			"delegate",
			"--name",
			"fix a",
			"--role",
			"leaf",
			"--model",
			"code",
			"--goal",
			"Fix a.",
			"--message",
			"Do it.",
			"--cwd",
			"../wt",
			"--reviews",
			"7",
			"--allow-publish",
			"--instructions-file",
			"~/i.md",
			"--design",
			"yours",
			"--state",
			"/state",
			"--group",
			"fixes",
		],
		asked: call("delegate", {
			name: "fix a",
			role: "leaf",
			model: "code",
			goal: "Fix a.",
			message: "Do it.",
			cwd: "../wt",
			reviews: "7",
			allowPublish: true,
			instructionsFile: "~/i.md",
			design: "yours",
			state: "/state",
			group: "fixes",
		}),
	},
	{
		name: "a delegate keeps --message-file to read before it sends",
		argv: ["delegate", "--continues", "fix a", "--message-file", "brief.md"],
		asked: call("delegate", { continues: "fix a" }, Option.some("brief.md")),
	},
	{
		name: "a group names its members",
		argv: ["group", "--name", "eval", "a", "b"],
		asked: call("group", { name: "eval", of: [{ ref: "a" }, { ref: "b" }] }),
	},
	{ name: "a cancel names its refs", argv: ["cancel", "a"], asked: call("cancel", { of: [{ ref: "a" }] }) },
	{ name: "a bare wait waits for any job", argv: ["wait"], asked: call("wait", {}) },
	{
		name: "a wait takes refs and a timeout in any order",
		argv: ["wait", "a", "--timeout", "30", "b"],
		asked: call("wait", { of: [{ ref: "a" }, { ref: "b" }], timeout: 30 }),
	},
	{ name: "ls takes nothing", argv: ["ls"], asked: call("ls", {}) },
	{ name: "--help asks for the usage", argv: ["--help"], asked: help },
	{ name: "-h asks for the usage", argv: ["-h"], asked: help },
	{ name: "--help after a command asks for the usage", argv: ["watch", "--help"], asked: help },
];

test.each(calls)("$name", ({ argv, asked }) => {
	expect(askedOf(argv)).toEqual(Result.succeed(asked));
});

const refusals = [
	{ argv: [], why: "give a command" },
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
		why: "give the brief with --message or --message-file, not both",
	},
	{ argv: ["delegate", "--name", "a", "--name", "b"], why: "--name is given twice" },
	{ argv: ["delegate", "stray"], why: "stray is not a flag" },
	{ argv: ["group", "a"], why: "give a --name" },
	{ argv: ["group", "--name", "eval"], why: "give at least one ref" },
	{ argv: ["cancel"], why: "give at least one ref" },
	{ argv: ["cancel", "--name", "x", "a"], why: "--name is not a flag" },
	{ argv: ["wait", "--timeout"], why: "--timeout needs a value" },
	{ argv: ["ls", "a"], why: "a is not a flag" },
];

test.each(refusals)("ow $argv is a usage error: $why", ({ argv, why }) => {
	expect(askedOf(argv)).toEqual(Result.fail(why));
});

const Line = Schema.fromJsonString(Schema.Json);

test("ow sends one line with the tool, its params and its folder, prints the details, and exits 1 on an error reply or no socket", () =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = `${scratch}/socket/pi.sock`;
		const lines = yield* Ref.make<ReadonlyArray<string>>([]);

		yield* fs.writeFileString(`${scratch}/brief.md`, "Fix a.\n");

		yield* listen({
			path,
			handle: (line) =>
				Effect.as(
					Ref.update(lines, Arr.append(line)),
					Str.includes('"cancel"')(line)
						? '{"isError":true,"details":{"error":"NotFound","message":"no work a"}}'
						: '{"isError":false,"details":{"ref":"tests"}}',
				),
		});

		const inPi = { PI_OWNED_WORK_SOCK: path };

		const run = (env: Readonly<Record<string, string>>, argv: ReadonlyArray<string>) =>
			ow({ argv, env, cwd: scratch });

		const reports = {
			watch: yield* run(inPi, ["watch", "--name", "tests", "--", "bun", "test"]),
			delegate: yield* run(inPi, ["delegate", "--continues", "fix a", "--message-file", "brief.md"]),
			cancel: yield* run(inPi, ["cancel", "a"]),
			unset: yield* run({}, ["ls"]),
			empty: yield* run({ PI_OWNED_WORK_SOCK: "" }, ["ls"]),
			usage: yield* run(inPi, ["spawn"]),
		};

		const got = yield* Ref.get(lines);
		const sent = yield* Effect.forEach(got, (line) => Schema.decodeEffect(Line)(line));

		const noSocket = [
			"ow: PI_OWNED_WORK_SOCK is unset: ow works only inside pi, and agy outside pi starts delegates with ow-spawn",
		];

		expect({ sent, reports }).toEqual({
			sent: [
				{ tool: "watch", params: { name: "tests", command: "bun test" }, cwd: scratch },
				{ tool: "delegate", params: { continues: "fix a", message: "Fix a.\n" }, cwd: scratch },
				{ tool: "cancel", params: { of: [{ ref: "a" }] }, cwd: scratch },
			],
			reports: {
				watch: { stdout: ['{"ref":"tests"}'], stderr: [], exitCode: 0 },
				delegate: { stdout: ['{"ref":"tests"}'], stderr: [], exitCode: 0 },
				cancel: { stdout: ['{"error":"NotFound","message":"no work a"}'], stderr: [], exitCode: 1 },
				unset: { stdout: [], stderr: noSocket, exitCode: 1 },
				empty: { stdout: [], stderr: noSocket, exitCode: 1 },
				usage: { stdout: [], stderr: [owUsage, "ow: spawn is not an ow command"], exitCode: 2 },
			},
		});
	}).pipe(
		Effect.scoped,
		Effect.provide(Layer.provideMerge(briefSourcesLayer, NodeServices.layer)),
		Effect.runPromise,
	));
