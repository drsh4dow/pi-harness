import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as ChildProcess from "effect/process/ChildProcess";
import * as Str from "effect/String";

import { combinedOutputOf, exitWith, passthrough, stdoutOfBinary } from "./index.ts";

const outAndErr = ChildProcess.make("sh", ["-c", "echo out; echo err >&2; exit 5"]);

const sortedLines = (output: string) => Arr.sort(Str.split("\n")(output), Order.String);

test("combinedOutputOf succeeds on an exit code it is told to accept, with stdout and stderr untrimmed", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const output = yield* combinedOutputOf({ command: outAndErr, succeedsOn: [0, 5] });

			expect(sortedLines(output)).toEqual(["", "err", "out"]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("combinedOutputOf fails with the trimmed combined output on any other exit code", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const why = yield* Effect.flip(combinedOutputOf({ command: outAndErr, succeedsOn: [0] }));

			expect(sortedLines(why)).toEqual(["err", "out"]);
		}).pipe(Effect.provide(NodeServices.layer)),
	));

test("exitWith sets the exit code the process ends with", () => {
	const before = process.exitCode;

	const restore = Effect.sync(() => {
		process.exitCode = before;
	});

	return Effect.runPromise(
		Effect.gen(function* () {
			yield* exitWith(3);

			expect(process.exitCode).toBe(3);
		}).pipe(Effect.ensuring(restore)),
	);
});

const groupOf = (pid: number) =>
	stdoutOfBinary({
		binary: "ps",
		args: ["-o", "pgid=", "-p", String(pid)],
		cwd: "/",
		env: { PATH: Bun.env["PATH"] },
		failed: (why) => why,
	});

test("passthrough runs the command in the folder named, and a child not detached stays in the caller's process group", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const scratch = yield* fs.makeTempDirectoryScoped();
			const folder = yield* fs.realPath(scratch);
			const report = 'pwd > where; ps -o pgid= -p "$$" > group';
			const code = yield* passthrough({ binary: "sh", args: ["-c", report], cwd: folder, detached: false });
			const where = yield* fs.readFileString(`${folder}/where`);
			const group = yield* fs.readFileString(`${folder}/group`);
			const own = yield* groupOf(process.pid);

			expect({ code: Number(code), where: Str.trim(where), group: Str.trim(group) }).toEqual({
				code: 0,
				where: folder,
				group: Str.trim(own),
			});
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));
