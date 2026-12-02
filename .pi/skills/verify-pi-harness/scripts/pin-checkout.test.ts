import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pinScript = join(import.meta.dir, "pin-checkout.sh");
const doctorScript = join(import.meta.dir, "doctor.sh");
const folders: string[] = [];

const run = (command: string, args: readonly string[]) => {
	const done = spawnSync(command, args, { encoding: "utf8" });
	return { status: done.status, output: done.stdout + done.stderr };
};

const git = (dir: string, ...args: string[]) =>
	run("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args]);

const source = () => {
	const root = mkdtempSync(join(tmpdir(), "pin-"));
	folders.push(root);
	const repo = join(root, "repo");
	git(root, "init", "-q", "-b", "main", repo);
	writeFileSync(join(repo, "a.txt"), "a\n");
	git(repo, "add", "a.txt");
	git(repo, "commit", "-qm", "start");
	return { root, repo, checkout: join(root, "checkout") };
};

const isolationLine = (checkout: string) =>
	run("sh", [doctorScript, checkout, join(checkout, "no-agent")])
		.output.split("\n")
		.find((line) => line.includes("its own repo") || line.includes("another repo"));

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test("a branch made in a pinned checkout stays out of the repo it was pinned from, and doctor passes the pin", () => {
	const { repo, checkout } = source();
	expect(run("sh", [pinScript, repo, "HEAD", checkout]).status).toBe(0);
	expect(git(checkout, "rev-parse", "HEAD").output).toBe(git(repo, "rev-parse", "HEAD").output);
	expect(git(checkout, "branch", "probe").status).toBe(0);
	expect(git(repo, "branch", "--list", "probe").output).toBe("");
	expect(isolationLine(checkout)).toStartWith("ok ");
});

test("doctor fails a checkout made with git worktree", () => {
	const { repo, checkout } = source();
	git(repo, "worktree", "add", "-q", "--detach", checkout, "HEAD");
	expect(isolationLine(checkout)).toStartWith("FAIL ");
});
