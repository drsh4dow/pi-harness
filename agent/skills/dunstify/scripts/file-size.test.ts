import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const script = join(import.meta.dir, "file-size.sh");

type Files = Record<string, string | Uint8Array>;

type Fixture = { tracked?: Files; untracked?: Files; limits?: string; paths?: string[] };

const writeFiles = (repo: string, files: Files) => {
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), content);
	}
};

const runFileSize = ({ tracked = {}, untracked = {}, limits = "", paths = [] }: Fixture) => {
	const repo = mkdtempSync(join(tmpdir(), "file-size-"));
	try {
		spawnSync("git", ["init", "-q"], { cwd: repo });
		writeFiles(repo, tracked);
		spawnSync("git", ["add", "-A"], { cwd: repo });
		writeFiles(repo, { ...untracked, "size-limits.txt": limits });
		const run = spawnSync("sh", [script, "size-limits.txt", ...paths], { cwd: repo, encoding: "utf8" });
		return { status: run.status, output: run.stdout + run.stderr };
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
};

const bytes = (count: number) => "x".repeat(count);

const overCap = (path: string, tokens: number, cap = 5000) =>
	`${path} is ${String(tokens)} tokens, over the cap of ${String(cap)}. Apply the folder rule: make it a folder named for its concept, put what callers use in its edge file, and place each part by the placement order.\n`;

test("a file over 5000 tokens fails with the folder rule", () => {
	const { status, output } = runFileSize({
		tracked: { "src/big file.ts": bytes(24_000), "src/small.ts": bytes(100) },
	});
	expect(status).toBe(1);
	expect(output).toBe(overCap("src/big file.ts", 6000));
});

test("a file of 20000 bytes passes and one of 20001 bytes fails", () => {
	expect(runFileSize({ tracked: { "src/a.ts": bytes(20_000) } }).status).toBe(0);
	expect(runFileSize({ tracked: { "src/a.ts": bytes(20_001) } }).output).toBe(overCap("src/a.ts", 5001));
});

test("a lockfile, a binary file and a generated file over the cap pass", () => {
	const { status, output } = runFileSize({
		tracked: {
			"web/package-lock.json": bytes(30_000),
			"assets/logo.png": new Uint8Array(30_000),
			"gen/set.ts": bytes(30_000),
			"gen/true.ts": bytes(30_000),
			".gitattributes": "gen/set.ts linguist-generated\ngen/true.ts linguist-generated=true\n",
		},
	});
	expect(output).toBe("");
	expect(status).toBe(0);
});

test("a file line raises the cap and a folder line is ignored", () => {
	const limits = "src/a.ts 6000 one parser until 2099-01-01\nsrc 40 baseline\n";
	expect(runFileSize({ tracked: { "src/a.ts": bytes(24_000) }, limits }).status).toBe(0);
	expect(runFileSize({ tracked: { "src/a.ts": bytes(24_001) }, limits }).output).toBe(overCap("src/a.ts", 6001, 6000));
});

test("a baselined file passes at its count and fails once it grows", () => {
	const limits = "src/a.ts 6000 baseline\n";
	expect(runFileSize({ tracked: { "src/a.ts": bytes(24_000) }, limits }).status).toBe(0);
	expect(runFileSize({ tracked: { "src/a.ts": bytes(24_004) }, limits }).output).toBe(overCap("src/a.ts", 6001, 6000));
});

test("a baselined file that shrank asks for the lower count", () => {
	const { status, output } = runFileSize({
		tracked: { "src/a.ts": bytes(22_000) },
		limits: "src/a.ts 6000 baseline\n",
	});
	expect(status).toBe(1);
	expect(output).toBe("src/a.ts is 5500 tokens. Lower its baseline line in size-limits.txt to 5500.\n");
});

test("a baselined file at the cap or under asks to delete its line", () => {
	const { status, output } = runFileSize({
		tracked: { "src/a.ts": bytes(20_000) },
		limits: "src/a.ts 6000 baseline\n",
	});
	expect(status).toBe(1);
	expect(output).toBe("src/a.ts is 5000 tokens. Delete its baseline line in size-limits.txt.\n");
});

test("a baseline line for a file that no longer exists fails", () => {
	const { status, output } = runFileSize({
		tracked: { "src/kept.ts": bytes(100), "lib/kept.ts": bytes(100) },
		limits: "src/gone.ts 6000 baseline\nlib/other.ts 6000 baseline\nsrc 40 baseline\n",
		paths: ["src"],
	});
	expect(status).toBe(1);
	expect(output).toBe("src/gone.ts is 0 tokens. Delete its baseline line in size-limits.txt.\n");
});

test("a baseline line for a missing file fails when the path is . or ./src/", () => {
	for (const path of [".", "./src/"]) {
		const { status, output } = runFileSize({
			tracked: { "src/kept.ts": bytes(100) },
			limits: "src/gone.ts 6000 baseline\n",
			paths: [path],
		});
		expect(status).toBe(1);
		expect(output).toBe("src/gone.ts is 0 tokens. Delete its baseline line in size-limits.txt.\n");
	}
});

test("an untracked file is checked and an ignored one is not", () => {
	const { status, output } = runFileSize({
		tracked: { ".gitignore": "ignored.ts\n" },
		untracked: { "new.ts": bytes(20_001), "ignored.ts": bytes(30_000) },
	});
	expect(status).toBe(1);
	expect(output).toBe(overCap("new.ts", 5001));
});

test("a path argument limits the check to the files under it", () => {
	const { status, output } = runFileSize({
		tracked: { "a/big.ts": bytes(20_001), "b/big.ts": bytes(20_001) },
		paths: ["a/"],
	});
	expect(status).toBe(1);
	expect(output).toBe(overCap("a/big.ts", 5001));
});

test("a missing limits file or a folder outside git fails with the usage", () => {
	const missing = spawnSync("sh", [script, "absent.txt"], { encoding: "utf8" });
	expect(missing.status).toBe(2);
	expect(missing.stderr).toContain("usage:");
	const outside = mkdtempSync(join(tmpdir(), "file-size-"));
	try {
		writeFileSync(join(outside, "size-limits.txt"), "");
		const run = spawnSync("sh", [script, "size-limits.txt"], { cwd: outside, encoding: "utf8" });
		expect(run.status).toBe(2);
		expect(run.stderr).toContain("is outside a git repo. usage:");
	} finally {
		rmSync(outside, { recursive: true, force: true });
	}
});
