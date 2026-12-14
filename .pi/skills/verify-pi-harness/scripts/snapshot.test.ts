import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stubTools } from "./stub-tools.fixture.ts";

const repo = join(import.meta.dir, "..", "..", "..", "..");
const manifest = join(import.meta.dir, "..", "evals", "dunstify.json");
const snapshotScript = join(import.meta.dir, "snapshot.ts");
const seedScript = join(import.meta.dir, "seed-root.sh");
const gates = "agent/skills/dunstify/references/gates.md";
const folders: string[] = [];

const run = (command: string, args: readonly string[], env?: NodeJS.ProcessEnv) => {
	const done = spawnSync(command, args, { env, encoding: "utf8" });
	return { status: done.status, output: done.stdout + done.stderr };
};

const git = (dir: string, ...args: string[]) =>
	run("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args]);

const world = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "snapshot-")));
	folders.push(root);
	const checkout = join(root, "checkout");
	for (const path of ["agent/skills/dunstify", "agent/skills/codebase-design"]) {
		cpSync(join(repo, path), join(checkout, path), { recursive: true });
	}
	const project = join(root, "project");
	mkdirSync(project);
	git(project, "init", "-q", "-b", "main");
	writeFileSync(join(project, "a.txt"), "a\n");
	git(project, "add", "a.txt");
	git(project, "commit", "-qm", "start");
	const state = join(root, "from", "notes-api", "dunstify");
	mkdirSync(state, { recursive: true });
	writeFileSync(join(state, "STATE.md"), "# notes-api: dunstify\n");
	writeFileSync(join(root, "prompt.txt"), "/skill:dunstify\n");
	const agent = join(root, "agent");
	mkdirSync(agent);
	symlinkSync(join(checkout, "agent", "skills"), join(agent, "skills"));
	return { root, checkout, project, state, agent, snapshot: join(root, "snapshot"), ...stubTools(root) };
};

const save = (w: ReturnType<typeof world>, ...flags: string[]) =>
	run(
		"bun",
		[
			snapshotScript,
			"save",
			manifest,
			"S2",
			w.project,
			w.state,
			join(w.root, "prompt.txt"),
			w.snapshot,
			"--repo",
			w.checkout,
			...flags,
		],
		w.env,
	);

const snapshotBytes = (snapshot: string) =>
	Object.fromEntries(
		readdirSync(snapshot, { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name))]),
	);

const check = (w: ReturnType<typeof world>) =>
	run("bun", [snapshotScript, "check", manifest, w.snapshot, "--repo", w.checkout], w.env);

const seed = (w: ReturnType<typeof world>, runDir: string, agent = w.agent) =>
	run("sh", [seedScript, "--dry-run", w.snapshot, agent, runDir, "60"], w.env);

const launch = (w: ReturnType<typeof world>, runDir: string, agent = w.agent) =>
	run("sh", [seedScript, w.snapshot, agent, runDir, "60"], w.env);

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test("a saved snapshot is fresh, goes stale naming the changed file, and is fresh again once rekeyed", () => {
	const w = world();
	expect(save(w).status).toBe(0);
	const key = JSON.parse(readFileSync(join(w.snapshot, "key.json"), "utf8"));
	expect(key).toMatchObject({ stage: "S2", state: "notes-api/dunstify", manifest: ".pi/skills/verify-pi-harness/evals/dunstify.json" });
	expect(check(w).status).toBe(0);

	appendFileSync(join(w.checkout, gates), "\nedited\n");
	const stale = check(w);
	expect(stale.status).toBe(1);
	expect(stale.output).toContain(`changed ${gates}`);

	const rekeyed = run("bun", [snapshotScript, "rekey", manifest, "S2", w.snapshot, "--repo", w.checkout], w.env);
	expect(rekeyed.output).toContain(`changed ${gates}`);
	expect(check(w).status).toBe(0);
});

test("a key edited by hand is stale", () => {
	const w = world();
	save(w);
	const path = join(w.snapshot, "key.json");
	writeFileSync(path, readFileSync(path, "utf8").replace(/"key": "[0-9a-f]+"/u, `"key": "${"0".repeat(64)}"`));
	const stale = check(w);
	expect(stale.status).toBe(1);
	expect(stale.output).toContain("edited by hand");
});

test("a second save refuses to replace the snapshot unless --replace is passed", () => {
	const w = world();
	expect(save(w).status).toBe(0);
	const first = snapshotBytes(w.snapshot);
	writeFileSync(join(w.project, "b.txt"), "b\n");
	git(w.project, "add", "b.txt");
	git(w.project, "commit", "-qm", "second");

	const refused = save(w);
	expect(refused.status).toBe(2);
	expect(refused.output).toContain(`${w.snapshot} already exists`);
	expect(snapshotBytes(w.snapshot)).toEqual(first);

	expect(save(w, "--replace").status).toBe(0);
	const runDir = join(w.root, "run");
	expect(seed(w, runDir).status).toBe(0);
	expect(git(join(runDir, "project"), "rev-parse", "HEAD").output).toBe(git(w.project, "rev-parse", "main").output);
});

test("a project with uncommitted changes is not saved", () => {
	const w = world();
	writeFileSync(join(w.project, "a.txt"), "changed\n");
	const saved = save(w);
	expect(saved.status).toBe(2);
	expect(saved.output).toContain("uncommitted changes");
});

test("a seeded run holds the project's main, no remote, and the state where a root reads it, every time", () => {
	const w = world();
	save(w);
	const runDir = join(w.root, "run");
	for (const _ of [1, 2]) {
		expect(seed(w, runDir).status).toBe(0);
		expect(git(join(runDir, "project"), "rev-parse", "HEAD").output).toBe(git(w.project, "rev-parse", "main").output);
		expect(git(join(runDir, "project"), "remote").output).toBe("");
		expect(readFileSync(join(runDir, "home/.local/state/pi-agent/notes-api/dunstify/STATE.md"), "utf8")).toBe(
			"# notes-api: dunstify\n",
		);
		expect(readFileSync(join(runDir, "prompt.txt"), "utf8")).toBe("/skill:dunstify\n");
	}
});

test("a stale snapshot is refused before anything is seeded", () => {
	const w = world();
	save(w);
	appendFileSync(join(w.checkout, gates), "\nedited\n");
	const runDir = join(w.root, "run");
	const seeded = seed(w, runDir);
	expect(seeded.status).toBe(3);
	expect(seeded.output).toContain(`changed ${gates}`);
	expect(run("ls", [runDir]).status).not.toBe(0);
});

test("a seeded root reaches its agent folder through ~/.pi/agent, also when the agent folder sits there", () => {
	const w = world();
	save(w);
	const runDir = join(w.root, "run");
	expect(launch(w, runDir).output).toContain("exit 0");
	expect(readFileSync(join(runDir, "reply.txt"), "utf8")).toBe(`${w.agent}\n${w.agent}\n`);

	const placedRun = join(w.root, "placed-run");
	const placed = join(placedRun, "home", ".pi", "agent");
	mkdirSync(dirname(placed), { recursive: true });
	renameSync(w.agent, placed);
	expect(launch(w, placedRun, placed).output).toContain("exit 0");
	expect(readFileSync(join(placedRun, "reply.txt"), "utf8")).toBe(`${placed}\n${placed}\n`);
	expect(readdirSync(placed)).toEqual(["skills"]);
});

test("a seeded run folder whose ~/.pi or ~/.pi/agent holds something else, or an agent folder with no skills, is refused before anything is seeded or started, also on a dry run", () => {
	const w = world();
	save(w);
	const runDir = join(w.root, "run");
	const state = join(runDir, "home/.local/state/pi-agent/notes-api/dunstify");
	mkdirSync(join(runDir, "project"), { recursive: true });
	mkdirSync(state, { recursive: true });
	writeFileSync(join(runDir, "project", "mine.txt"), "mine\n");
	writeFileSync(join(state, "STATE.md"), "mine\n");
	writeFileSync(join(runDir, "prompt.txt"), "mine\n");
	const dotPi = join(runDir, "home", ".pi");
	const link = join(dotPi, "agent");
	const other = join(w.root, "other");
	const noSkills = join(w.checkout, "devtools");
	mkdirSync(other);
	mkdirSync(noSkills);
	const expectRefused = (named: string, agent = w.agent) => {
		const before = snapshotBytes(runDir);
		const beforeEntries = readdirSync(runDir, { recursive: true });
		for (const start of [seed, launch]) {
			const refused = start(w, runDir, agent);
			expect(refused.status).toBe(2);
			expect(refused.output).toContain(named);
			expect(snapshotBytes(runDir)).toEqual(before);
			expect(readdirSync(runDir, { recursive: true })).toEqual(beforeEntries);
		}
	};

	expectRefused(noSkills, noSkills);

	mkdirSync(dotPi);
	symlinkSync(other, link);
	expectRefused(link);

	rmSync(link);
	symlinkSync(join(w.root, "missing"), link);
	expectRefused(link);

	rmSync(link);
	mkdirSync(link);
	writeFileSync(join(link, "kept"), "kept\n");
	expectRefused(link);

	rmSync(dotPi, { recursive: true });
	writeFileSync(dotPi, "kept\n");
	expectRefused(link);

	expect(existsSync(w.started)).toBe(false);
	expect(readdirSync(other)).toEqual([]);
});
