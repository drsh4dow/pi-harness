import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "headless-root.sh");
const folders: string[] = [];

const executable = (path: string, body: string) => {
	writeFileSync(path, `#!/bin/sh\n${body}\n`);
	chmodSync(path, 0o755);
};

const world = () => {
	const root = mkdtempSync(join(tmpdir(), "headless-root-"));
	folders.push(root);
	const bin = join(root, "bin");
	mkdirSync(bin);
	executable(
		join(bin, "herdr-core"),
		`mkdir -p "$(dirname "$HC_SOCKET")"\necho $$ >"$XDG_RUNTIME_DIR/core.pid"\nexec ${process.execPath} -e 'Bun.listen({ unix: process.env.HC_SOCKET, socket: { data() {} } })'`,
	);
	executable(join(bin, "hc"), `kill "$(cat "$XDG_RUNTIME_DIR/core.pid")"`);
	executable(join(bin, "pi"), `realpath "$HOME/.pi/agent/marker" "$PI_CODING_AGENT_DIR/marker"`);
	const agent = join(root, "agent");
	mkdirSync(agent);
	writeFileSync(join(agent, "marker"), "");
	const project = join(root, "project");
	mkdirSync(project);
	writeFileSync(join(root, "prompt.txt"), "hello\n");
	return { root, bin, agent, project, run: join(root, "run") };
};

const headlessRoot = (w: ReturnType<typeof world>) => {
	const done = spawnSync("sh", [script, w.agent, w.project, join(w.root, "prompt.txt"), w.run, "30"], {
		encoding: "utf8",
		env: { ...process.env, PATH: `${w.bin}:${process.env.PATH}` },
	});
	return { status: done.status, output: done.stdout + done.stderr };
};

const reply = (w: ReturnType<typeof world>) => readFileSync(join(w.run, "reply.txt"), "utf8");

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test("a root reaches its agent folder through ~/.pi/agent as through PI_CODING_AGENT_DIR, on every launch in a run folder", () => {
	const w = world();
	const marker = join(w.agent, "marker");
	expect(headlessRoot(w).output).toContain("exit 0");
	expect(reply(w)).toBe(`${marker}\n${marker}\n`);
	expect(headlessRoot(w).output).toContain("exit 0");
	expect(reply(w)).toBe(`${marker}\n${marker}\n`);
});

test("a run folder whose ~/.pi/agent holds another agent folder is refused before pi starts, and the other folder stays", () => {
	const w = world();
	const other = join(w.root, "other");
	mkdirSync(other);
	mkdirSync(join(w.run, "home", ".pi"), { recursive: true });
	symlinkSync(other, join(w.run, "home", ".pi", "agent"));
	const done = headlessRoot(w);
	expect(done.status).toBe(2);
	expect(done.output).toContain(join(w.run, "home", ".pi", "agent"));
	expect(existsSync(join(w.run, "reply.txt"))).toBe(false);
	expect(existsSync(join(other, "agent"))).toBe(false);
});
