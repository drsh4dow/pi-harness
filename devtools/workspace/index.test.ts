import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { run, scratchFolder, spawned } from "#devtools/testing/index.ts";
import { manifests } from "./contract.ts";

const scratch = scratchFolder("workspace");
const repo = `${import.meta.dirname}/../..`;

const files = [
	...manifests,
	".gitignore",
	"devtools/workspace/index.ts",
	"devtools/workspace/contract.ts",
	"devtools/harness/index.ts",
	"src/client/git/index.ts",
	"src/client/child-process/index.ts",
];

const standIn = `#!/bin/sh
printf '%s\\n' "$2" >> ran
test "$2" != "$FAIL"
`;

const fixture = (name: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const cwd = `${scratch}/${name}`;

		yield* Effect.forEach(files, (file) =>
			Effect.promise(() => Bun.write(`${cwd}/${file}`, Bun.file(`${repo}/${file}`))),
		);
		yield* Effect.promise(() => Bun.$`git init -q && git add . && ln -s ${repo}/node_modules node_modules`.cwd(cwd));
		yield* fs.makeDirectory(`${cwd}/bin`);
		yield* fs.writeFileString(`${cwd}/bin/bun`, standIn);
		yield* fs.chmod(`${cwd}/bin/bun`, 0o755);

		const execute = (task: string, fail = "") =>
			spawned({
				cwd,
				command: [process.execPath, "run", task],
				env: { ...Bun.env, PATH: `${cwd}/bin:${Bun.env["PATH"] ?? ""}`, FAIL: fail },
			});

		const ran = Effect.orElseSucceed(fs.readFileString(`${cwd}/ran`), () => "");

		const expectRuns = (text: string) =>
			Effect.map(ran, (actual) => {
				expect(actual).toBe(text);
			});

		return { cwd, fs, execute, expectRuns };
	});

test.each(["gates", "check"])("%s checks untracked and deleted manifests before dispatch", (task) =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute, expectRuns } = yield* fixture(task);
			const extra = `${cwd}/other/project.json`;

			yield* Effect.promise(() => Bun.write(extra, "{}"));

			const added = yield* execute(task);

			expect(added.code).not.toBe(0);
			expect(added.stderr).toContain('Unexpected manifest: expected [], got ["other/project.json"]');

			yield* fs.remove(extra);
			yield* fs.remove(`${cwd}/agent/skills/dumpfile/cli/package.json`);

			const removed = yield* execute(task);

			expect(removed.code).not.toBe(0);
			expect(removed.stderr).toContain(
				'Missing manifest: expected [], got ["agent/skills/dumpfile/cli/package.json"]',
			);

			yield* expectRuns("");
		}),
	),
);

test.each([
	{ name: "project", from: '"name": "pi-harness"', to: '"name": "other"', message: "Nx project coverage" },
	{ name: "prerequisite", from: '"dependsOn": [', to: '"dependsOn": [], "ignored": [', message: "pi-harness:check" },
	{ name: "missing", from: '"gates": {', to: '"other": {', message: "Nx target coverage" },
	{ name: "command", from: "bun run native-gates", to: "true", message: "pi-harness:gates" },
	{ name: "cache", from: '"check": {', to: '"check": { "cache": true,', message: "pi-harness:check" },
	{ name: "native", from: "bun run --parallel", to: "true", message: "package.json script native-gates" },
	{ name: "leaf", from: "oxlint src", to: "echo src", message: "package.json script lint" },
	{ name: "suite", from: "sh devtools/test.sh", to: "true", message: "package.json script test" },
])("check rejects $name drift before dispatch", ({ name, from, to, message }) =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute, expectRuns } = yield* fixture(name);
			const file = `${cwd}/package.json`;
			const contents = yield* fs.readFileString(file);

			yield* fs.writeFileString(file, Str.replaceAll(from, to)(contents));

			const result = yield* execute("check");

			expect(result.code).not.toBe(0);
			expect(result.stderr).toContain(message);

			yield* expectRuns("");
		}),
	),
);

test("the public commands propagate failures and never run tests before gates succeed", () =>
	run(
		Effect.gen(function* () {
			const { execute, expectRuns } = yield* fixture("dispatch");
			const gates = yield* execute("gates");

			expect(gates.code).toBe(0);

			yield* expectRuns("native-gates\n");

			const failed = yield* execute("check", "native-gates");

			expect(failed.code).not.toBe(0);

			yield* expectRuns("native-gates\nnative-gates\n");

			const suite = yield* execute("check", "test");

			expect(suite.code).not.toBe(0);

			yield* expectRuns("native-gates\nnative-gates\nnative-gates\ntest\n");
		}),
	));
