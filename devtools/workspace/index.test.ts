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
	".dependency-cruiser.json",
	"bun.lock",
	"bunfig.toml",
	"tsconfig.json",
	"devtools/boundaries.sh",
	"devtools/workspace/index.ts",
	"devtools/workspace/closure.ts",
	"devtools/workspace/contract.ts",
	"devtools/harness/index.ts",
	"src/primitives/hash.ts",
	"src/client/git/index.ts",
	"src/client/child-process/index.ts",
];

const standIn = `#!/bin/sh
case "$2" in
	boundary-inputs|boundaries|'') exec "$BUN" "$@" ;;
esac
printf '%s\\n' "$2" >> ran
test "$2" != "$FAIL"
`;

const fixture = (name: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const cwd = `${scratch}/${name}/repo`;

		yield* Effect.forEach(files, (file) =>
			Effect.promise(() => Bun.write(`${cwd}/${file}`, Bun.file(`${repo}/${file}`))),
		);
		yield* Effect.promise(() =>
			Bun.$`git init -q && git add . && ln -s ${repo}/node_modules ../node_modules && mkdir -p bin node_modules/.bin agent/extensions agent/bin patches src/features/sample`.cwd(
				cwd,
			),
		);
		yield* fs.writeFileString(`${cwd}/node_modules/.bin/nx`, 'require("nx");\n');
		yield* fs.writeFileString(
			`${cwd}/node_modules/.bin/depcruise`,
			`#!/bin/sh\nexec "${repo}/node_modules/.bin/depcruise" "$@"\n`,
		);
		yield* fs.chmod(`${cwd}/node_modules/.bin/depcruise`, 0o755);
		yield* fs.writeFileString(`${cwd}/src/features/sample/index.ts`, "export const sample = 1;\n");
		yield* fs.writeFileString(`${cwd}/bin/bun`, standIn);
		yield* fs.chmod(`${cwd}/bin/bun`, 0o755);

		const execute = (task: string, fail = "", skip = false) =>
			spawned({
				cwd,
				command: [process.execPath, "run", task],
				env: {
					PATH: `${cwd}/bin:${repo}/node_modules/.bin:${Bun.env["PATH"] ?? ""}`,
					HOME: `${scratch}/${name}`,
					BUN: process.execPath,
					FAIL: fail,
					NX_SKIP_NX_CACHE: String(skip),
				},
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
			yield* fs.remove(`${cwd}/agent/skills/dunstify/framework/examples/alchemy/turbo.json`);

			const removed = yield* execute(task);

			expect(removed.code).not.toBe(0);
			expect(removed.stderr).toContain(
				'Missing manifest: expected [], got ["agent/skills/dunstify/framework/examples/alchemy/turbo.json"]',
			);

			yield* expectRuns("");
		}),
	),
);

test.each([
	{ name: "project", from: '"name": "pi-harness"', to: '"name": "other"', message: "Nx project coverage" },
	{ name: "prerequisite", from: '"dependsOn": [', to: '"dependsOn": [], "ignored": [', message: "pi-harness:gates" },
	{ name: "missing", from: '"gates": {', to: '"other": {', message: "Nx target coverage" },
	{ name: "command", from: "bun run native-gates", to: "true", message: "pi-harness:native-gates" },
	{ name: "inputs", from: "PI_BOUNDARY_INPUTS", to: "STALE", message: "pi-harness:boundaries" },
	{ name: "outputs", from: '"outputs": []', to: '"outputs": ["{projectRoot}/src"]', message: "pi-harness:boundaries" },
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

const hit = "Nx read the output from the cache instead of running the command for 1 out of 3 tasks";

test("only boundaries hits; ignored source changes surface the same violation warm and cold", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute, expectRuns } = yield* fixture("reuse");
			const first = yield* execute("gates");

			expect(first.code, first.stderr).toBe(0);
			expect(first.stderr).not.toContain("Running boundaries uncached");
			expect(first.stdout).toContain("no dependency violations found");
			expect(first.stdout).not.toContain(hit);

			yield* fs.writeFileString(`${cwd}/README.md`, "# unrelated\n");
			yield* Effect.promise(() => Bun.write(`${cwd}/node_modules/.cache/jiti/worktree-oxlint.config.mjs`, ""));

			const second = yield* execute("gates");

			expect(second.code).toBe(0);
			expect(second.stdout).toContain(hit);

			yield* expectRuns("native-gates\nnative-gates\n");
			yield* fs.writeFileString(`${cwd}/.git/info/exclude`, "src/client/ignored\n");
			yield* Effect.promise(() =>
				Bun.write(`${cwd}/src/client/ignored/index.ts`, 'import "#src/features/sample/index.ts";\n'),
			);

			for (const skip of [false, true]) {
				const failed = yield* execute("check", "", skip);

				expect(failed.code).not.toBe(0);
				expect(failed.stdout).toContain(
					"error client-imports: src/client/ignored/index.ts → src/features/sample/index.ts",
				);
			}

			yield* expectRuns("native-gates\nnative-gates\nnative-gates\nnative-gates\n");
		}),
	));

test.concurrent.each([
	{ name: "alias", specifier: "#outside" },
	{ name: "relative", specifier: "../../../outside.ts" },
])("$name imports outside the fingerprint run cold even when only the dependency changes", ({ name, specifier }) =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture(name);

			if (name === "alias") {
				const manifest = `${cwd}/package.json`;
				const contents = yield* fs.readFileString(manifest);

				yield* fs.writeFileString(
					manifest,
					Str.replace('"imports": {', '"imports": { "#outside": "./outside.ts",')(contents),
				);
			}

			yield* fs.writeFileString(`${cwd}/src/features/sample/index.ts`, `import "${specifier}";\n`);
			yield* fs.writeFileString(`${cwd}/outside.ts`, "export {};\n");
			yield* fs.writeFileString(`${cwd}/outside.scenario.ts`, "export {};\n");

			const first = yield* execute("gates");

			expect(first.code, first.stderr).toBe(0);
			expect(first.stderr).toContain("outside boundary inputs");

			yield* fs.writeFileString(`${cwd}/outside.ts`, 'import "./outside.scenario.ts";\n');

			for (const skip of [false, true]) {
				const failed = yield* execute("gates", "", skip);

				expect(failed.code).not.toBe(0);
				expect(failed.stdout).toContain("error no-scenario-imports: outside.ts → outside.scenario.ts");
			}
		}),
	),
);

test("install, config, patch and lock drift each change the boundary fingerprint", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture("drift");

			const filesToChange = [
				"node_modules/tool.d.ts",
				"node_modules/tool.js",
				"patches/package.patch",
				"tsconfig.json",
				"bun.lock",
			];

			const fingerprint = Effect.map(execute("boundary-inputs"), ({ code, stdout, stderr }) => {
				expect(code, stderr).toBe(0);

				return stdout;
			});

			let previous = yield* fingerprint;

			for (const file of filesToChange) {
				yield* fs.writeFileString(`${cwd}/${file}`, "\n", { flag: "a" });

				const changed = yield* fingerprint;

				expect(changed, file).not.toBe(previous);

				previous = changed;
			}
		}),
	));

test("an install change invalidates the cached boundary result", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture("install");
			const first = yield* execute("gates");

			expect(first.code, first.stderr).toBe(0);
			expect(first.stderr).not.toContain("Running boundaries uncached");

			yield* fs.writeFileString(`${cwd}/node_modules/tool.js`, "export {};\n");

			const changed = yield* execute("gates");

			expect(changed.code, changed.stderr).toBe(0);
			expect(changed.stderr).not.toContain("Running boundaries uncached");
			expect(changed.stdout).not.toContain(hit);
		}),
	));

test("a failed fingerprint runs cold", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture("fallback");

			yield* fs.remove(`${cwd}/patches`, { recursive: true });

			const fallback = yield* execute("gates");

			expect(fallback.code).toBe(0);
			expect(fallback.stderr).toContain("Running boundaries uncached");
			expect(fallback.stdout).toContain("Skipped (--skip-nx-cache)");
		}),
	));

test("the boundary gate rejects an empty dependency graph", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture("empty");

			yield* fs.writeFileString(
				`${cwd}/node_modules/.bin/depcruise`,
				"#!/bin/sh\necho 'no dependency violations found (0 modules, 0 dependencies cruised)'\n",
			);

			const empty = yield* execute("gates");

			expect(empty.code).not.toBe(0);
			expect(empty.stdout + empty.stderr).toContain("expected a nonempty SWC dependency graph");
		}),
	));

test("a source edit during boundary validation cannot publish a pass under the old inputs", () =>
	run(
		Effect.gen(function* () {
			const { cwd, fs, execute } = yield* fixture("mid-run");

			yield* fs.writeFileString(
				`${cwd}/node_modules/.bin/depcruise`,
				"#!/bin/sh\necho 'export {};' > src/features/sample/index.ts\necho '(2 modules, 1 dependencies cruised)'\n",
			);

			const result = yield* execute("gates");

			expect(result.code).not.toBe(0);
			expect(result.stdout + result.stderr).toContain("boundary inputs changed");
		}),
	));

test.concurrent("the public commands propagate failures and never run tests before gates succeed", () =>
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
