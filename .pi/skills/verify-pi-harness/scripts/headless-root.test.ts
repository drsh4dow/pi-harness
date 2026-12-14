import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stubTools } from "./stub-tools.fixture.ts";

const script = join(import.meta.dir, "headless-root.sh");
const folders: string[] = [];

const world = () => {
	const root = mkdtempSync(join(tmpdir(), "headless-root-"));
	folders.push(root);
	const agent = join(root, "agent");
	mkdirSync(agent);
	const project = join(root, "project");
	mkdirSync(project);
	writeFileSync(join(root, "prompt.txt"), "hello\n");
	return { root, agent, project, run: join(root, "run"), ...stubTools(root) };
};

const headlessRoot = (w: ReturnType<typeof world>, agent = w.agent) => {
	const done = spawnSync("sh", [script, agent, w.project, join(w.root, "prompt.txt"), w.run, "30"], {
		encoding: "utf8",
		env: w.env,
	});
	return { status: done.status, output: done.stdout + done.stderr };
};

const reply = (w: ReturnType<typeof world>) => readFileSync(join(w.run, "reply.txt"), "utf8");

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test("a root reaches its agent folder through ~/.pi/agent as through PI_CODING_AGENT_DIR, on every launch in a run folder", () => {
	const w = world();
	expect(headlessRoot(w).output).toContain("exit 0");
	expect(reply(w)).toBe(`${w.agent}\n${w.agent}\n`);
	expect(headlessRoot(w).output).toContain("exit 0");
	expect(reply(w)).toBe(`${w.agent}\n${w.agent}\n`);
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
	expect(existsSync(w.started)).toBe(false);
	expect(existsSync(join(other, "agent"))).toBe(false);
});

test("an agent folder placed at the run folder's ~/.pi/agent is used as it is", () => {
	const w = world();
	const placed = join(w.run, "home", ".pi", "agent");
	mkdirSync(join(w.run, "home", ".pi"), { recursive: true });
	renameSync(w.agent, placed);
	expect(headlessRoot(w, placed).output).toContain("exit 0");
	expect(reply(w)).toBe(`${placed}\n${placed}\n`);
	expect(readdirSync(placed)).toEqual([]);
});

test("a run folder whose ~/.pi/agent is another real folder is refused before anything starts, and the folder stays as it was", () => {
	const w = world();
	const other = join(w.run, "home", ".pi", "agent");
	mkdirSync(other, { recursive: true });
	writeFileSync(join(other, "kept"), "");
	const done = headlessRoot(w);
	expect(done.status).toBe(2);
	expect(done.output).toContain(other);
	expect(existsSync(w.started)).toBe(false);
	expect(readdirSync(other)).toEqual(["kept"]);
});
