import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";

import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { Self } from "#src/features/owned-work/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { callOf } from "./flags.ts";

const scratch = scratchFolder("ow-spawn-flags");

const parent = Self.Root({ role: "root", level: 1 });

const services = Layer.provideMerge(briefSourcesLayer, NodeServices.layer);

const parsed = (argv: ReadonlyArray<string>) => Effect.result(callOf({ argv, cwd: scratch, parent }));

const everyFlag = [
	"--role",
	"owner",
	"--model",
	"code",
	"--goal",
	"Cap the retries.",
	"--message",
	"Build the cap.\n--role is just text here",
	"--cwd",
	"../worktree",
	"--reviews",
	"https://github.com/o/r/pull/7",
	"--allow-publish",
	"--instructions-file",
	"~/.pi/agent/instructions/cut-pass.md",
	"--design",
	"yours",
	"--state",
	"/state/retries",
	"--group",
	"retry cap",
];

test("every flag lands in the delegate call under its parameter's name", () =>
	Effect.gen(function* () {
		const call = yield* parsed(everyFlag);

		expect(call).toEqual(
			Result.succeed({
				role: "owner",
				model: "code",
				goal: "Cap the retries.",
				message: "Build the cap.\n--role is just text here",
				cwd: "../worktree",
				reviews: "https://github.com/o/r/pull/7",
				allowPublish: true,
				instructionsFile: "~/.pi/agent/instructions/cut-pass.md",
				design: "yours",
				state: "/state/retries",
				group: "retry cap",
			}),
		);
	}).pipe(Effect.provide(services), Effect.runPromise));

test("--message-file reads the brief from a file, found from the folder ow-spawn runs in", () =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const brief = "Review the retry cap.\n\nEnd with a verdict line.\n";

		yield* fs.writeFileString(`${scratch}/brief.md`, brief);

		const call = yield* parsed(["--role", "leaf", "--model", "review", "--message-file", "brief.md"]);

		expect(call).toEqual(Result.succeed({ role: "leaf", model: "review", message: brief }));
	}).pipe(Effect.provide(services), Effect.runPromise));

const refusals = [
	{
		name: "a continuation, which it does not run",
		argv: ["--continues", "delegate-1"],
		why: "--continues is not a flag",
	},
	{ name: "a name, which is the terminal's", argv: ["--name", "scout"], why: "--name is not a flag" },
	{ name: "a flag with no value", argv: ["--message", "Do it.", "--goal"], why: "--goal needs a value" },
	{
		name: "a flag given twice",
		argv: ["--message", "Do it.", "--goal", "x", "--goal", "y"],
		why: "--goal is given twice",
	},
	{
		name: "a switch given twice",
		argv: ["--allow-publish", "--allow-publish"],
		why: "--allow-publish is given twice",
	},
	{ name: "no brief", argv: ["--role", "leaf"], why: "give the brief with --message or --message-file" },
	{
		name: "a brief given twice",
		argv: ["--message", "Do it.", "--message-file", "brief.md"],
		why: "give the brief with --message or --message-file, not both",
	},
	{
		name: "a brief file that is not there",
		argv: ["--message-file", "missing.md"],
		why: "cannot read --message-file missing.md: NotFound",
	},
	{
		name: "a role a root cannot start",
		argv: ["--message", "Do it.", "--role", "root"],
		why: "--role must be equal to one of the allowed values",
	},
	{
		name: "a blank goal and a blank group",
		argv: ["--message", "Do it.", "--goal", " ", "--group", ""],
		why: String.raw`--goal must match pattern "\S", --group must match pattern "\S"`,
	},
];

test.each(refusals)("ow-spawn refuses $name", ({ argv, why }) =>
	Effect.gen(function* () {
		const call = yield* parsed(argv);

		expect(call).toEqual(Result.fail(why));
	}).pipe(Effect.provide(services), Effect.runPromise),
);
