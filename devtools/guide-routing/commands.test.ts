import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { run } from "#devtools/testing/index.ts";
import { artifact, command, repoGit, save } from "./commands.ts";

test("project commands replace the environment and preserve the exit code and both streams", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const repo = yield* fs.makeTempDirectoryScoped();
			const project = { repo, env: { HOME: repo } };

			const result = yield* command(
				project,
				["sh", "-c", 'read -r line; echo "$line"; echo "$HOME:$TMPDIR" >&2; exit 7'],
				{ input: "hello\n" },
			);

			expect({ ...result, code: Number(result.code) }).toEqual({ code: 7, stdout: "hello\n", stderr: `${repo}:\n` });

			yield* repoGit(project, "init", "-q");
			const gitHome = yield* repoGit(project, "-c", 'alias.home=!echo "$HOME:$TMPDIR"', "home");

			expect(gitHome).toBe(`${repo}:\n`);
		}),
	));

test("only regular project files enter evidence, and a private record is never overwritten", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();
			const repo = `${folder}/project`;
			const log = `${folder}/evidence.json`;
			yield* fs.makeDirectory(repo);
			yield* fs.writeFileString(`${repo}/note`, "note");
			yield* save(log, { task: "done" });
			yield* fs.symlink(log, `${repo}/leak`);

			const files = yield* Effect.forEach(["note", "leak", "../evidence.json"], (name) => artifact({ repo }, name));
			const refused = yield* Effect.isFailure(save(log, { task: "retry" }));
			const info = yield* fs.stat(log);

			expect(files).toEqual(["note", "", ""]);
			expect(refused).toBe(true);
			expect(info.mode % 0o1000).toBe(0o600);
		}),
	));
