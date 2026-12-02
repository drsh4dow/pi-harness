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

const commit = (sandbox: Sandbox, repo: string, files: Record<string, string>, daysAgo = 0) => {
	writeFiles(repo, files);
	const date = new Date(Date.now() - daysAgo * dayMs).toISOString();
	const env = { ...sandbox.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
	spawnSync("git", ["add", "-A"], { cwd: repo, env });
	const run = spawnSync("git", ["commit", "-qm", `commit ${String(daysAgo)} days ago`], {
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
			"src/index.ts": lines(5, 'import { v0 } from "./app";'),
			"src/app.ts": lines(7, 'import { v0 } from "#src/store/db";'),
			"src/app.test.ts": lines(9, 'import { v0 } from "./index";'),
			"src/big.ts": lines(601),
			"src/limit.ts": lines(600),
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
			sourceLines: 4 + 3 + 5 + 8 + 9 + 601 + 600 + 21 + 20,
			modules: [
				{ path: "src/big.ts", lines: 601, files: 1, commits90d: 1 },
				{ path: "src/limit.ts", lines: 600, files: 1, commits90d: 1 },
				{ path: "src/wide", lines: 21, files: 21, commits90d: 1 },
				{ path: "src/full", lines: 20, files: 20, commits90d: 1 },
				{ path: "src/app.ts", lines: 8, files: 1, commits90d: 2 },
				{ path: "src/store", lines: 7, files: 2, commits90d: 0 },
				{ path: "src/index.ts", lines: 5, files: 1, commits90d: 1 },
			],
		});
	});

	test("counts import edges between modules through relative and subpath imports, without tests", () => {
		expect(result).toMatchObject({
			importEdges: [
				{ from: "src/app.ts", to: "src/store", imports: 1 },
				{ from: "src/index.ts", to: "src/app.ts", imports: 1 },
			],
		});
	});

	test("counts commits of the last 90 days", () => {
		expect(result).toMatchObject({ commits90d: 2 });
	});

	test("lists files over 600 lines and folders over 20 entries, leaving ignored folders out", () => {
		expect(result).toMatchObject({
			filesOver600: [{ path: "src/big.ts", lines: 601 }],
			foldersOver20: [{ path: "src/wide", entries: 21 }],
		});
	});

	test("leaves rule counts empty without a ceiling", () => {
		expect(result).toMatchObject({ ruleCounts: null, unstableRules: [], runs: [] });
	});
});

describe("a run of measure.ts", () => {
	const sandbox = makeSandbox();

	afterAll(() => {
		rmSync(sandbox.dir, { recursive: true, force: true });
	});

	test("a repo without TypeScript or JavaScript has no import edges", async () => {
		const repo = makeRepo(sandbox, "python");
		writeFiles(repo, { "lib/app.py": "import os\n" });
		expect(await report(sandbox, [repo, "--root", "lib"])).toMatchObject({
			importEdges: null,
			modules: [{ path: "lib/app.py", lines: 1 }],
		});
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
