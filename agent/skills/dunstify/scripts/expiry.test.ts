import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "expiry.sh");

const runExpiry = (lines: string) => {
	const folder = mkdtempSync(join(tmpdir(), "expiry-"));
	try {
		writeFileSync(join(folder, "size-limits.txt"), lines);
		const run = spawnSync("sh", [script, "size-limits.txt"], { cwd: folder, encoding: "utf8" });
		return { status: run.status, output: run.stdout + run.stderr };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
};

test("an exception past its date fails and names the line", () => {
	const { status, output } = runExpiry("src/a.ts 700 one parser until 2000-01-31\n");
	expect(status).toBe(1);
	expect(output).toContain("size-limits.txt:1 expired on 2000-01-31. Fix the cause");
});

const daysOut = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("an exception before its date and a line with no date pass", () => {
	expect(runExpiry(`src/a.ts 700 one parser until ${daysOut(30)}\nsrc/wide 40 baseline\n`).status).toBe(0);
});

test("an exception dated more than 90 days out fails", () => {
	const { status, output } = runExpiry(`src/a.ts 700 one parser until ${daysOut(120)}\n`);
	expect(status).toBe(1);
	expect(output).toContain("An exception lasts at most 90 days");
});

test("a missing file fails with the usage", () => {
	const run = spawnSync("sh", [script, "absent.txt"], { encoding: "utf8" });
	expect(run.status).toBe(2);
	expect(run.stderr).toContain("absent.txt is not a file. usage:");
});
