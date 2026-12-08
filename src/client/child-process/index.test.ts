import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { passthrough, stdoutOfBinary } from "./index.ts";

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
