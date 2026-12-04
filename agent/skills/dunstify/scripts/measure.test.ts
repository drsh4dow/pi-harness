import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const script = join(import.meta.dir, "measure.ts");
const dayMs = 24 * 60 * 60 * 1000;

type Sandbox = { dir: string; env: Record<string, string | undefined> };

const makeSandbox = (): Sandbox => {
	const dir = mkdtempSync(join(tmpdir(), "measure-"));
	mkdirSync(join(dir, "config"));
	writeFileSync(join(dir, "gitconfig"), "");
	const env = {
		...process.env,
		XDG_CONFIG_HOME: join(dir, "config"),
		GIT_CONFIG_GLOBAL: join(dir, "gitconfig"),
		GIT_CONFIG_NOSYSTEM: "1",
		GIT_AUTHOR_NAME: "t",
		GIT_AUTHOR_EMAIL: "t@example.com",
		GIT_COMMITTER_NAME: "t",
		GIT_COMMITTER_EMAIL: "t@example.com",
	};
	return { dir, env };
};

const writeFiles = (root: string, files: Record<string, string>) => {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
};

const makeRepo = (sandbox: Sandbox, name: string) => {
	const repo = join(sandbox.dir, name);
	mkdirSync(repo);
	spawnSync("git", ["init", "-q"], { cwd: repo, env: sandbox.env });
	return repo;
};

const datedEnv = (sandbox: Sandbox, daysAgo: number) => {
	const date = new Date(Date.now() - daysAgo * dayMs).toISOString();
	return { ...sandbox.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
};

const commit = (
	sandbox: Sandbox,
	repo: string,
	files: Record<string, string>,
	daysAgo = 0,
	subject = `commit ${String(daysAgo)} days ago`,
) => {
	writeFiles(repo, files);
	const env = datedEnv(sandbox, daysAgo);
	spawnSync("git", ["add", "-A"], { cwd: repo, env });
	const run = spawnSync("git", ["commit", "-qm", subject], {
		cwd: repo,
		env,
		encoding: "utf8",
	});
	expect(run.stderr).toBe("");
};

const measure = async (sandbox: Sandbox, args: string[]) => {
	const child = Bun.spawn(["bun", script, ...args], { env: sandbox.env, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, status] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	return { status, stdout, stderr };
};

const report = async (sandbox: Sandbox, args: string[]) => {
	const run = await measure(sandbox, args);
	expect({ status: run.status, stderr: run.stderr }).toMatchObject({ status: 0 });
	const parsed: unknown = JSON.parse(run.stdout);
	return parsed;
};

const lines = (count: number, first = "") => {
	const filler = Array.from(
		{ length: count - (first === "" ? 0 : 1) },
		(_, index) => `export const v${String(index)} = ${String(index)};`,
	);
	return `${[...(first === "" ? [] : [first]), ...filler].join("\n")}\n`;
};

const bytes = (count: number) => {
	const shell = 'export const s = "";\n';
	return shell.replace('""', `"${"a".repeat(count - shell.length)}"`);
};

const folder = (path: string, entries: number) =>
	Object.fromEntries(
		Array.from({ length: entries }, (_, index) => [`${path}/f${String(index)}.ts`, "export const f = 1;\n"]),
	);

describe("a TypeScript repo", () => {
	const sandbox = makeSandbox();
	let result: unknown;

	beforeAll(async () => {
		const repo = makeRepo(sandbox, "repo");
		commit(
			sandbox,
			repo,
			{
				"package.json": JSON.stringify({ imports: { "#src/*": "./src/*" } }),
				"src/store/db.ts": lines(4, 'import { v0 } from "./cache";'),
				"src/store/cache.ts": lines(3),
			},
			100,
		);
		commit(sandbox, repo, {
			".gitignore": "src/generated/\n",
			".gitattributes":
				"src/schema.json linguist-generated\nsrc/api.json linguist-generated=true\nsrc/marked.txt binary\n",
			"src/index.ts": lines(5, 'import { v0 } from "./app";'),
			"src/app.ts": lines(7, 'import { v0 } from "#src/store/db";'),
			"src/app.test.ts": lines(9, 'import { v0 } from "./index";'),
			"src/big.ts": bytes(20_001),
			"src/limit.ts": bytes(20_000),
			"src/bun.lock": "a".repeat(30_000),
			"src/logo.png": `\0${"a".repeat(30_000)}`,
			"src/marked.txt": "a".repeat(30_000),
			"src/schema.json": "a".repeat(30_000),
			"src/api.json": "a".repeat(30_000),
			...folder("src/wide", 21),
			...folder("src/full", 20),
			...folder("src/generated", 30),
		});
		commit(sandbox, repo, { "src/app.ts": lines(8, 'import { v0 } from "#src/store/db";') }, 2);
		result = await report(sandbox, [repo]);
	});

	afterAll(() => {
		rmSync(sandbox.dir, { recursive: true, force: true });
	});

	test("counts lines of non-test source per module, with its files and recent commits", () => {
		expect(result).toMatchObject({
			roots: ["src"],
			sourceLines: 4 + 3 + 5 + 8 + 1 + 1 + 21 + 20,
			modules: [
				{ path: "src/wide", lines: 21, files: 21, commits90d: 1 },
				{ path: "src/full", lines: 20, files: 20, commits90d: 1 },
				{ path: "src/app.ts", lines: 8, files: 1, commits90d: 2 },
				{ path: "src/store", lines: 7, files: 2, commits90d: 0 },
				{ path: "src/index.ts", lines: 5, files: 1, commits90d: 1 },
				{ path: "src/big.ts", lines: 1, files: 1, commits90d: 1 },
				{ path: "src/limit.ts", lines: 1, files: 1, commits90d: 1 },
			],
		});
	});

	test("counts import edges between modules through relative and subpath imports, without tests", () => {
		expect(result).toMatchObject({
			importEdges: [
				{ from: "src/app.ts", to: "src/store", imports: 1 },
				{ from: "src/index.ts", to: "src/app.ts", imports: 1 },
			],
			importCycles: [],
		});
	});

	test("counts test lines against source lines", () => {
		expect(result).toMatchObject({ copyLoad: { testLines: 9, testLinesPerSourceLine: 0.14, proseLines: 0 } });
	});

	test("counts commits of the last 90 days", () => {
		expect(result).toMatchObject({ commits90d: 2 });
	});

	test("lists files over 5000 tokens and folders over 20 entries, leaving out lockfiles, binaries, generated files and ignored folders", () => {
		expect(result).toMatchObject({
			filesOver5000Tokens: [{ path: "src/big.ts", tokens: 5001 }],
			foldersOver20: [{ path: "src/wide", entries: 21 }],
		});
	});

	test("leaves rule counts empty without a ceiling", () => {
		expect(result).toMatchObject({ ruleCounts: null, unstableRules: [], runs: [] });
	});
});

describe("a Python repo in a src layout", () => {
	const sandbox = makeSandbox();
	let result: unknown;

	beforeAll(async () => {
		const repo = makeRepo(sandbox, "repo");
		writeFiles(repo, {
			"src/app/__init__.py": "",
			"src/app/main.py": [
				'"""Entry point.',
				"",
				"Run import app.cli to start.",
				'"""',
				"# Wire the app together.",
				"import os",
				"import app.core.models",
				"import app.api as api, json",
				"from app import util  # the helpers",
				"",
			].join("\n"),
			"src/app/api/__init__.py": "from app.core import (\n    models,\n    base,\n)\n",
			"src/app/api/routes.py": [
				"from typing import TYPE_CHECKING",
				"",
				"if TYPE_CHECKING:",
				"    from app.util import helper",
				"",
				"",
				"def handler():",
				'    """Handle a request."""',
				"    from .. import util",
				"    from app import main",
				"    return main, util",
				"",
			].join("\n"),
			"src/app/core/__init__.py": "from .models import Model\n",
			"src/app/core/models.py": [
				"from ..util import helper",
				"from . import base",
				"",
				"",
				"class Model:",
				'    """A model."""',
				"",
				"    # The id.",
				"    id = helper()",
				"",
			].join("\n"),
			"src/app/core/base.py": "BASE = 1\n",
			"src/app/util.py": "import json\n\n\ndef helper():\n    return json.dumps(1)\n",
			"src/app/cli.py": "from app.main import os\n",
			"src/app/tests/test_main.py": "from app import cli\n\n\ndef test_main():\n    assert cli\n",
		});
		result = await report(sandbox, [repo, "--root", "src/app"]);
	});

	afterAll(() => {
		rmSync(sandbox.dir, { recursive: true, force: true });
	});

	test("counts import edges through absolute, aliased, relative and function-level imports, without tests", () => {
		expect(result).toMatchObject({
			importEdges: [
				{ from: "src/app/api", to: "src/app/util.py", imports: 2 },
				{ from: "src/app/api", to: "src/app/core", imports: 1 },
				{ from: "src/app/api", to: "src/app/main.py", imports: 1 },
				{ from: "src/app/cli.py", to: "src/app/main.py", imports: 1 },
				{ from: "src/app/core", to: "src/app/util.py", imports: 1 },
				{ from: "src/app/main.py", to: "src/app/api", imports: 1 },
				{ from: "src/app/main.py", to: "src/app/core", imports: 1 },
				{ from: "src/app/main.py", to: "src/app/util.py", imports: 1 },
			],
		});
	});

	test("finds the import cycle between modules", () => {
		expect(result).toMatchObject({ importCycles: [["src/app/api", "src/app/main.py"]] });
	});

	test("counts comment and docstring lines as prose, and test lines against source lines", () => {
		expect(result).toMatchObject({
			sourceLines: 41,
			copyLoad: { testLines: 5, testLinesPerSourceLine: 0.12, proseLines: 8, proseShare: 0.195 },
		});
	});
});

describe("a run of measure.ts", () => {
	const sandbox = makeSandbox();

	afterAll(() => {
		rmSync(sandbox.dir, { recursive: true, force: true });
	});

	test("a repo without TypeScript, JavaScript or Python has no import edges", async () => {
		const repo = makeRepo(sandbox, "go");
		writeFiles(repo, { "lib/main.go": 'package main\n\nimport "fmt"\n' });
		expect(await report(sandbox, [repo, "--root", "lib"])).toMatchObject({
			importEdges: null,
			importCycles: null,
			modules: [{ path: "lib/main.go", lines: 3 }],
		});
	});

	test("lists each import cycle of two or more modules, largest first", async () => {
		const repo = makeRepo(sandbox, "cycles");
		writeFiles(repo, {
			"src/c.ts": 'import { b } from "./b";\nexport const c = b;\n',
			"src/b.ts": 'import { a } from "./a/index";\nexport const b = a;\n',
			"src/a/index.ts": 'import { c } from "../c";\nexport const a = c;\n',
			"src/x.ts": 'import { y } from "./y";\nexport const x = y;\n',
			"src/y.ts": 'import { x } from "./x";\nexport const y = x;\n',
			"src/main.ts": 'import { a } from "./a/index";\nimport { x } from "./x";\nexport const main = [a, x];\n',
		});
		expect(await report(sandbox, [repo])).toMatchObject({
			importCycles: [
				["src/a", "src/b.ts", "src/c.ts"],
				["src/x.ts", "src/y.ts"],
			],
		});
	});

	test("counts TypeScript lines that hold only line or block comments as prose", async () => {
		const repo = makeRepo(sandbox, "prose");
		writeFiles(repo, {
			"src/a.ts": [
				"// A line comment.",
				"/* A block",
				"",
				" * comment. */",
				"export const a = 1; // trailing",
				"/* inline */ export const b = 2;",
				"    /** One-line doc. */",
				"export const c = 3; /* opens",
				"   closes */",
				"",
			].join("\n"),
		});
		expect(await report(sandbox, [repo])).toMatchObject({
			sourceLines: 9,
			copyLoad: { testLines: 0, testLinesPerSourceLine: 0, proseLines: 6, proseShare: 0.667 },
		});
	});

	test("a root with no source has no ratios", async () => {
		const repo = makeRepo(sandbox, "empty");
		writeFiles(repo, { "src/a.test.ts": "export const a = 1;\n" });
		expect(await report(sandbox, [repo])).toMatchObject({
			sourceLines: 0,
			copyLoad: {
				testLines: 1,
				testLinesPerSourceLine: null,
				proseLines: 0,
				proseShare: null,
				mergedPrs30d: 0,
				reverts30d: 0,
			},
		});
	});

	test("counts pull requests merged into HEAD and reverts on any branch in the last 30 days", async () => {
		const repo = makeRepo(sandbox, "history");
		commit(sandbox, repo, { "src/a.ts": "export const a = 0;\n" }, 40, "fix: an old pull request (#3)");
		commit(sandbox, repo, { "src/a.ts": "export const a = 1;\n" }, 5, "feat: a squashed pull request (#8)");
		commit(sandbox, repo, { "src/a.ts": "export const a = 2;\n" }, 4, "chore: tidy");
		commit(sandbox, repo, { "src/a.ts": "export const a = 3;\n" }, 3, "revert: drop the tidy");
		spawnSync("git", ["checkout", "-qb", "side"], { cwd: repo, env: sandbox.env });
		commit(sandbox, repo, { "src/b.ts": "export const b = 1;\n" }, 2, 'Revert "feat: a squashed pull request"');
		commit(sandbox, repo, { "src/b.ts": "export const b = 2;\n" }, 2, "feat: a step on the side branch (#5)");
		spawnSync("git", ["checkout", "-q", "-"], { cwd: repo, env: sandbox.env });
		const merge = spawnSync("git", ["merge", "-q", "--no-ff", "-m", "Merge pull request #9 from me/side", "side"], {
			cwd: repo,
			env: datedEnv(sandbox, 1),
		});
		expect(merge.status).toBe(0);
		expect(await report(sandbox, [repo])).toMatchObject({ copyLoad: { mergedPrs30d: 2, reverts30d: 2 } });
	});

	test("a Python file that does not parse fails the run with its path", async () => {
		const repo = makeRepo(sandbox, "broken");
		writeFiles(repo, { "src/bad.py": "def broken(:\n" });
		const run = await measure(sandbox, [repo]);
		expect(run.status).toBe(1);
		expect(run.stderr).toContain("cannot parse the Python in src/bad.py");
	});

	test("records each command's exit code in order, a failing one included", async () => {
		const repo = makeRepo(sandbox, "runs");
		writeFiles(repo, { "src/a.ts": "export const a = 1;\n" });
		expect(await report(sandbox, [repo, "--run", "exit 3", "--run", "true"])).toMatchObject({
			runs: [
				{ command: "exit 3", exitCode: 3 },
				{ command: "true", exitCode: 0 },
			],
		});
	});

	test("a source root that does not exist fails with the usage", async () => {
		const repo = makeRepo(sandbox, "roots");
		const run = await measure(sandbox, [repo, "--root", "srcc"]);
		expect(run.status).toBe(2);
		expect(run.stderr).toContain("srcc is not a folder");
		expect(run.stdout).toBe("");
	});

	test("a repo that does not exist fails with the usage", async () => {
		const run = await measure(sandbox, [join(sandbox.dir, "missing")]);
		expect(run.status).toBe(2);
		expect(run.stderr).toContain("usage:");
	});

	test("counts each ceiling rule over two runs in a scratch copy it removes", async () => {
		const repo = makeRepo(sandbox, "ceiling-repo");
		const ceiling = join(sandbox.dir, "ceiling");
		const scratchParent = join(sandbox.dir, "tmp");
		mkdirSync(scratchParent);
		writeFiles(ceiling, {
			"package.json": JSON.stringify({ private: true, devDependencies: { oxlint: "1.92.0" } }),
			".oxlintrc.json": JSON.stringify({ rules: { "eslint/no-debugger": "error" } }),
		});
		writeFiles(repo, { "src/debug.ts": "debugger;\nexport const d = 1;\ndebugger;\n" });
		const run = await report({ ...sandbox, env: { ...sandbox.env, TMPDIR: scratchParent } }, [
			repo,
			"--ceiling",
			ceiling,
		]);
		expect(run).toEqual(expect.objectContaining({ ruleCounts: { "eslint(no-debugger)": 2 }, unstableRules: [] }));
		expect(readdirSync(scratchParent)).toEqual([]);
	}, 60_000);

	test("a type-aware ceiling runs the type-aware linter it installs", async () => {
		const repo = makeRepo(sandbox, "typed-repo");
		const ceiling = join(sandbox.dir, "typed-ceiling");
		writeFiles(ceiling, {
			"package.json": JSON.stringify({
				private: true,
				devDependencies: { oxlint: "1.92.0", "oxlint-tsgolint": "7.0.2006" },
			}),
			".oxlintrc.json": JSON.stringify({
				options: { typeAware: true },
				rules: { "typescript/no-floating-promises": "error" },
			}),
		});
		writeFiles(repo, {
			"tsconfig.json": JSON.stringify({ compilerOptions: { strict: true }, include: ["src"] }),
			"src/floating.ts": "Promise.resolve(1);\n",
		});
		const run = await report(sandbox, [repo, "--ceiling", ceiling]);
		expect(run).toEqual(expect.objectContaining({ ruleCounts: { "typescript(no-floating-promises)": 1 } }));
	}, 60_000);
});
