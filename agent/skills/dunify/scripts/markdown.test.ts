import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const script = join(import.meta.dir, "markdown.sh");

const runMarkdown = (files: string[], paths: string) => {
	const repo = mkdtempSync(join(tmpdir(), "markdown-"));
	try {
		spawnSync("git", ["init", "-q"], { cwd: repo });
		for (const file of files) {
			mkdirSync(join(repo, dirname(file)), { recursive: true });
			writeFileSync(join(repo, file), "# x\n");
		}
		writeFileSync(join(repo, "markdown-paths.txt"), paths);
		const run = spawnSync("sh", [script, "markdown-paths.txt"], { cwd: repo, encoding: "utf8" });
		return { status: run.status, output: run.stdout + run.stderr };
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
};

test("markdown on a listed path passes", () => {
	expect(runMarkdown(["README.md", "docs/adr/0001-layout.md"], "README.md\ndocs/adr/*\n").status).toBe(0);
});

test("markdown off every listed path fails and names the file", () => {
	const { status, output } = runMarkdown(["README.md", "src/features/reports/NOTES.md"], "README.md\n");
	expect(status).toBe(1);
	expect(output).toBe(
		"src/features/reports/NOTES.md is markdown outside markdown-paths.txt. Say it in a name, a type, an assertion, a test or an ADR, or list the path in markdown-paths.txt as an architecture change.\n",
	);
});

test("a missing paths file fails with the usage", () => {
	const run = spawnSync("sh", [script, "absent.txt"], { encoding: "utf8" });
	expect(run.status).toBe(2);
	expect(run.stderr).toContain("usage:");
});
