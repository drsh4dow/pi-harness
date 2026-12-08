import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_OWNED_WORK_BRIEF, pluginFiles } from "#src/client/agy/index.ts";
import { scratchFolder } from "#src/primitives/scratch.fixture.ts";
import { launchPlan } from "./launch.ts";

const settings = (workspace: string) => ({
	enableTerminalSandbox: false,
	trustedWorkspaces: [workspace],
	permissions: { deny: [`write_file(${workspace})`] },
});

const decodeJson = Schema.decodeOption(Schema.fromJsonString(Schema.Json));

const settingsDecoded = (args: ReadonlyArray<string>) =>
	Arr.map(args, (arg, index) =>
		args[index - 1] === "--settings" ? Option.getOrElse(decodeJson(arg), () => arg) : arg,
	);

test("the launch plan marks a root harness session, puts the bin folder first on PATH, and keeps the caller's flags last", () => {
	const plan = launchPlan({
		binDir: "/pi/agent/bin",
		cwd: "/work/repo",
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
		args: ["--model", "gemini-4-neon-high", "-p", "ship it"],
	});

	expect({ ...plan, args: settingsDecoded(plan.args) }).toEqual({
		args: [
			"--agent",
			"pi-root",
			"--dangerously-skip-permissions",
			"--settings",
			settings("/work/repo"),
			"--model",
			"gemini-4-neon-high",
			"-p",
			"ship it",
		],
		env: { HOME: "/home/u", PATH: "/pi/agent/bin:/usr/bin:/bin", PI_HARNESS_AGY: "1", PI_OWNED_WORK_ROLE: "root" },
	});
});

test.each([
	{ given: "no --model", args: ["-p", "ship it"], passed: ["--model", "gemini-4-neon-xhigh", "-p", "ship it"] },
	{
		given: "--model=gemini-4-neon-high",
		args: ["--model=gemini-4-neon-high", "-p", "ship it"],
		passed: ["--model=gemini-4-neon-high", "-p", "ship it"],
	},
])(
	"the launch plan given $given passes one model, the caller's or gemini-4-neon-xhigh, ahead of -p",
	({ args, passed }) => {
		const plan = launchPlan({ binDir: "/pi/agent/bin", cwd: "/work/repo", env: {}, args });

		expect(Arr.drop(plan.args, 5)).toEqual([...passed]);
	},
);

test("with no PATH to inherit, the launch plan's PATH is the bin folder alone", () => {
	const { env } = launchPlan({ binDir: "/pi/agent/bin", cwd: "/work/repo", env: {}, args: [] });

	expect(env["PATH"]).toBe("/pi/agent/bin");
});

const scratch = scratchFolder("agy-plugin-launch");

const binDir = `${import.meta.dirname}/../../../agent/bin`;

const fakeAgy = (validate: string) => `#!/bin/sh
log=\${0%/*}/../log
printf '%s\\n' "$1 $2" >> "$log/calls"
case "$1 $2" in
"plugin validate")
	printf '%s\\n' "$3" "$4" > "$log/validated"
	cp -r "$3" "$log/staged"
	${validate}
	;;
"plugin install") printf '%s\\n' "$3" > "$log/installed" ;;
*)
	printf '%s\\n' "$@" > "$log/args"
	env > "$log/env"
	exit 7
	;;
esac
`;

const worldWith = (name: string, validate: string, globalRule = "") =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const world = yield* fs.realPath(scratch).pipe(Effect.map((real) => `${real}/${name}`));

		yield* Effect.forEach(["bin", "log", "link", "home/.gemini/config"], (folder) =>
			fs.makeDirectory(`${world}/${folder}`, { recursive: true }),
		);
		yield* fs.writeFileString(`${world}/bin/agy`, fakeAgy(validate), { mode: 0o755 });
		yield* fs.symlink(`${binDir}/pi-agy`, `${world}/link/pi-agy`);
		yield* fs.writeFileString(`${world}/home/.gemini/config/AGENTS.md`, globalRule);
		yield* fs.writeFileString(`${world}/.env`, "FROM_WORKSPACE_DOTENV=1\n");

		return world;
	});

const linesOf = (text: string) => Arr.filter(Str.split(text, "\n"), Str.isNonEmpty);

const piAgyIn = (world: string, args: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const run = Bun.spawn([`${world}/link/pi-agy`, ...args], {
			cwd: world,
			env: {
				...Bun.env,
				PATH: `${world}/bin:${Bun.env["PATH"] ?? ""}`,
				HOME: `${world}/home`,
				PI_OWNED_WORK_LEVEL: "3",
			},
			stdout: "ignore",
			stderr: "pipe",
		});

		const { code, stderr } = yield* Effect.all({
			code: Effect.promise(() => run.exited),
			stderr: Effect.promise(() => new Response(run.stderr).text()),
		});

		return { code, stderr: linesOf(stderr) };
	});

const logged = (world: string, file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => Effect.map(fs.readFileString(`${world}/log/${file}`), linesOf));

test("pi-agy validates and installs the generated plugin under an empty global rule file, then runs agy as the root, without the workspace's .env, and exits with its code", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* worldWith("launched", ":");
			const bin = yield* fs.realPath(binDir);

			const got = yield* piAgyIn(world, ["--model", "gemini-4-neon-high", "-p", "say hi"]);

			const [staged = "", strict] = yield* logged(world, "validated");
			const env = yield* logged(world, "env");
			const args = yield* logged(world, "args");

			const stagedFiles = yield* Effect.forEach(pluginFiles({ hookCommand: `${bin}/agy-hook` }), ({ path }) =>
				Effect.map(fs.readFileString(`${world}/log/staged/${path}`), (content) => ({ path, content })),
			);

			expect(got).toEqual({ code: 7, stderr: [] });
			expect({
				calls: yield* logged(world, "calls"),
				strict,
				installed: yield* logged(world, "installed"),
				stagedFiles,
				stagedLeft: yield* fs.exists(staged),
				args: settingsDecoded(args),
			}).toEqual({
				calls: ["plugin validate", "plugin install", "--agent pi-root"],
				strict: "--strict",
				installed: [staged],
				stagedFiles: [...pluginFiles({ hookCommand: `${bin}/agy-hook` })],
				stagedLeft: false,
				args: [
					"--agent",
					"pi-root",
					"--dangerously-skip-permissions",
					"--settings",
					settings(world),
					"--model",
					"gemini-4-neon-high",
					"-p",
					"say hi",
				],
			});
			expect({
				marked: Arr.sort(
					Arr.filter(env, (line) => /^PI_(?:HARNESS_AGY|OWNED_WORK_)/u.test(line)),
					Order.String,
				),
				path: Arr.filter(env, Str.startsWith(`PATH=${bin}:${world}/bin:`)).length,
				fromDotenv: Arr.filter(env, Str.startsWith("FROM_WORKSPACE_DOTENV=")),
			}).toEqual({ marked: ["PI_HARNESS_AGY=1", "PI_OWNED_WORK_ROLE=root"], path: 1, fromDotenv: [] });
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("pi-agy given no --model runs agy on gemini-4-neon-xhigh, ahead of -p", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = yield* worldWith("defaulted", ":");

			const got = yield* piAgyIn(world, ["-p", "say hi"]);
			const args = yield* logged(world, "args");

			expect({ code: got.code, passed: Arr.drop(args, 5) }).toEqual({
				code: 7,
				passed: ["--model", "gemini-4-neon-xhigh", "-p", "say hi"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

const rejecting = `echo "  ✗ agents/pi-root.md: the frontmatter has no description"
	echo "Error: validation failed: 1 error, 0 warnings" >&2
	exit 1`;

test("pi-agy shows what agy's validation rejected, installs nothing, starts no session and exits 1", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const world = yield* worldWith("rejected", rejecting);

			const { code, stderr } = yield* piAgyIn(world, ["-p", "say hi"]);

			expect({ code, said: Arr.drop(stderr, 1), calls: yield* logged(world, "calls") }).toEqual({
				code: 1,
				said: [
					"✗ agents/pi-root.md: the frontmatter has no description",
					"Error: validation failed: 1 error, 0 warnings",
				],
				calls: ["plugin validate"],
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("pi-agy under a global rule file that holds text names it with its bytes, never runs agy, and exits 1", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* worldWith("rule-text", ":", "Always answer in French.\n");

			const got = yield* piAgyIn(world, ["-p", "say hi"]);

			expect({ ...got, agyRan: yield* fs.exists(`${world}/log/calls`) }).toEqual({
				code: 1,
				stderr: [
					`pi-agy: agy loads global rule files into every session: delete or empty ${world}/home/.gemini/config/AGENTS.md (25 bytes)`,
				],
				agyRan: false,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));
