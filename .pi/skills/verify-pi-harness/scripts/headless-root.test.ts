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
import { dirname, join } from "node:path";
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

test("a run folder whose ~/.pi/agent holds something else, or a missing agent folder, is refused before anything starts, and the run folder stays as it was", () => {
	const w = world();
	const link = join(w.run, "home", ".pi", "agent");
	const other = join(w.root, "other");
	const missing = join(w.root, "missing");
	mkdirSync(other);
	const cases: [named: string, agent: string, place: () => void][] = [
		[link, w.agent, () => symlinkSync(other, link)],
		[
			link,
			w.agent,
			() => {
				mkdirSync(link);
				writeFileSync(join(link, "kept"), "");
			},
		],
		[missing, missing, () => {}],
	];
	for (const [named, agent, place] of cases) {
		rmSync(w.run, { recursive: true, force: true });
		mkdirSync(dirname(link), { recursive: true });
		place();
		const before = readdirSync(w.run, { recursive: true });
		const done = headlessRoot(w, agent);
		expect(done.status).toBe(2);
		expect(done.output).toContain(named);
		expect(readdirSync(w.run, { recursive: true })).toEqual(before);
	}
	expect(existsSync(w.started)).toBe(false);
	expect(readdirSync(other)).toEqual([]);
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
