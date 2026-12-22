import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driftFixture } from "./budget-drift.ts";

const fixtures = join(import.meta.dir, "fixtures", "python");
const sample = join(fixtures, "sample");
const fills: Record<string, string> = JSON.parse(readFileSync(join(fixtures, "sample-fills.json"), "utf8"));
const kit = join(import.meta.dir, "..", "scripts", "kit.ts");
const placeholder = "<fill-[a-z-]+>";
const passed = expect.stringMatching(/^native-test: [1-9]\d* passed in /mu);
const baselineFiles = ["budget.txt", ".basedpyright/baseline.json", ".importlinter", "size-limits.txt"];
const scratch = mkdtempSync(join(tmpdir(), "dunstify-kit-python-"));
const repo = join(scratch, "repo");
const built = join(scratch, "built");

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, env: { ...process.env, FORCE_COLOR: "0" }, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, output: Bun.stripANSI(`${done.stdout.toString()}${done.stderr.toString()}`) };
};

const keptLines = (output: string) => output.split("\n").filter((line) => line.startsWith("kept "));

const fill = () => {
	const holding = () =>
		run(["git", "grep", "--untracked", "-l", "-E", placeholder], repo)
			.output.split("\n")
			.filter((file) => file !== "");
	for (const file of holding()) {
		const text = Object.entries(fills).reduce((filled, [token, value]) => filled.replaceAll(token, value), readFileSync(join(repo, file), "utf8"));
		writeFileSync(join(repo, file), text);
	}
	expect(holding()).toEqual([]);
};

const kitOnSample = () => {
	cpSync(sample, repo, { recursive: true });
	run(["git", "init", "-q"], repo);

	const install = run(["bun", kit, "python", repo], repo);
	expect(install.code).toBe(0);
	expect(install.output).toContain("copied pyproject.toml");
	expect(keptLines(install.output)).toEqual(["kept src/app/registry.py: uv run python tools/registry.py writes it"]);
	const again = run(["bun", kit, "python", repo], repo).output;
	expect(again).not.toMatch(/^copied /mu);
	expect(keptLines(again)).toEqual(keptLines(install.output));

	fill();
	const prepared = run(["sh", "tools/prepare.sh"], repo);
	expect(prepared.code, prepared.output).toBe(0);
	run(["git", "add", "-A"], repo);
};

beforeAll(() => {
	kitOnSample();
	expect(run(["cp", "-a", repo, built], scratch).code).toBe(0);
}, 240_000);

beforeEach(() => {
	rmSync(repo, { force: true, recursive: true });
	expect(run(["cp", "-a", built, repo], scratch).code).toBe(0);
});

afterAll(() => {
	rmSync(scratch, { force: true, recursive: true });
});

test(
	"the kit's check passes raw on the sample, and its gate tests fail each gate on a fixture with its message",
	() => {
		expect(run(["make", "check"], repo)).toMatchObject({ code: 0, output: passed });
	},
	{ timeout: 240_000 },
);

describe("the tally client with a SQLite owner", () => {
	beforeEach(() => {
		rmSync(join(repo, "src/app/client/tallies"), { recursive: true });
		cpSync(join(fixtures, "refactored"), repo, { recursive: true });
		expect(run(["git", "add", "-A"], repo).code).toBe(0);
	});

	test(
		"a private rename, pure extraction, import reorder and replacement store preserve the command",
		() => {
			expect(run(["make", "check"], repo)).toMatchObject({ code: 0, output: passed });
		},
		{ timeout: 240_000 },
	);

	test("Ruff rejects a second writer even with an aliased constructor", () => {
		const writer = "src/app/features/tally/_reset.py";
		writeFileSync(join(repo, writer), 'from sqlite3 import connect as open_db\n\nwith open_db("tallies.db") as db:\n    _ = db.execute("DELETE FROM votes")\n');
		expect(run(["uv", "run", "ruff", "check", writer, "--output-format", "concise"], repo)).toMatchObject({
			code: 1,
			output: expect.stringContaining("TID251 `sqlite3` is banned: Call app.client.db.query."),
		});
	});

	test("a peer feature must import tally through its package", () => {
		const report = join(repo, "src/app/features/report");
		mkdirSync(report);
		const edge = join(report, "__init__.py");
		writeFileSync(edge, 'from app.features.tally import command\n\n__all__ = ["command"]\n');
		expect(run(["uv", "run", "lint-imports"], repo).code).toBe(0);
		writeFileSync(edge, 'from app.features.tally._command import command\n\n__all__ = ["command"]\n');
		expect(run(["uv", "run", "lint-imports"], repo)).toMatchObject({
			code: 1,
			output: expect.stringContaining("app.features.report -> app.features.tally._command"),
		});
	});

	test("the database edge cannot re-export its owner's driver", () => {
		writeFileSync(join(repo, "src/app/client/db/__init__.py"), 'from app.client.db._query import query, sqlite3 as driver\n\n__all__ = ["driver", "query"]\n');
		expect(run(["uv", "run", "pytest", "-q", "tests/test_owner.py"], repo)).toMatchObject({
			code: 1,
			output: expect.stringContaining("FAILED tests/test_owner.py::test_public_database_operations"),
		});
	});

	test("a returned database connection violates the counter protocol", () => {
		writeFileSync(join(repo, "src/app/client/db/_query.py"), 'import sqlite3\n\n\ndef query(name: str) -> sqlite3.Connection:\n    return sqlite3.connect(name)\n');
		expect(run(["uv", "run", "basedpyright", "tests/test_owner.py"], repo)).toMatchObject({
			code: 1,
			output: expect.stringMatching(/Connection.*_Counter[\s\S]*reportArgumentType/u),
		});
	});
});

test("a narrowed naming gate fails preflight even if there are no offending imports", () => {
	const file = join(repo, "Makefile");
	const raw = readFileSync(file, "utf8");
	writeFileSync(file, raw.replace("*/features/*/*", "*/removed/*/*"));
	expect(run(["node", "tools/workspace.ts"], repo)).toMatchObject({
		code: 1,
		output: expect.stringContaining("Restore the native gates in Makefile"),
	});
});

test(
	"tools/budget.py records a baseline that only falls, and finish refuses while a count is left, then deletes the baseline and restores the raw gates",
	() => {
		const read = (file: string) => readFileSync(join(repo, file), "utf8");
		const gates = () => run(["make", "gates"], repo);
		const budget = (...verb: string[]) => run(["uv", "run", "python", "tools/budget.py", ...verb], repo);
		const commit = () => run(["git", "add", "-A"], repo);
		const planted = "src/app/features/tally/_planted.py";
		const plant = (text: string) => {
			writeFileSync(join(repo, planted), text);
			expect(run(["uv", "run", "ruff", "format", planted], repo).code).toBe(0);
		};
		const raw = { contracts: read(".importlinter"), limits: read("size-limits.txt"), makefile: read("Makefile") };
		const rejectDrift = driftFixture(repo, "Makefile", [...baselineFiles, "pins/tally.scenario", "tools/budget.py"], budget);
		plant('# planted\nfrom app.registry import COMMANDS\n\ncount: int = "one"\nbreakpoint()\n');
		mkdirSync(join(repo, "data"));
		writeFileSync(join(repo, "data/huge.txt"), "x".repeat(20_001));

		rejectDrift("record", raw.makefile.replace("ast-grep scan", "ast-grep changed"));
		expect(budget("record")).toMatchObject({ code: 0 });
		commit();
		expect(read("Makefile")).toContain("\tuv run python tools/budget.py\n");
		expect(read("Makefile")).not.toContain("uv run basedpyright");
		expect(read("budget.txt")).toBe(`${planted} F401 1\n${planted} T100 1\n${planted} no-comments 1\n`);
		expect(read(".basedpyright/baseline.json")).toContain('"code": "reportAssignmentType"');
		expect(read(".importlinter")).toContain("ignore_imports =\n\tapp.features.tally._planted -> app.registry\n");
		expect(read("size-limits.txt")).toBe(`${raw.limits}data/huge.txt 5001 baseline\n`);
		expect(run(["make", "check"], repo)).toMatchObject({ code: 0, output: passed });

		const recorded = baselineFiles.map((file) => read(file));
		const raised = `${planted} T100: 2 found, budget.txt allows 1.`;
		appendFileSync(join(repo, planted), "breakpoint()\n");
		expect(gates().output).toContain(raised);
		expect(budget("record")).toMatchObject({ code: 1, output: expect.stringContaining(`${raised}\nuv run python tools/budget.py record only lowers the baseline`) });
		expect(baselineFiles.map((file) => read(file))).toEqual(recorded);

		rmSync(join(repo, planted));
		const edited = read("Makefile").replace("uv run python tools/budget.py", "uv run python tools/budget.py --changed");
		rejectDrift("record", edited);
		rejectDrift("finish", edited);
		expect(gates().output).toContain("Run uv run python tools/budget.py record and commit the lower one.");
		expect(budget("record").code).toBe(0);
		commit();
		expect([read("budget.txt"), read(".basedpyright/baseline.json").replaceAll(/\s/gu, ""), read(".importlinter")]).toEqual(["", '{"files":{}}', raw.contracts]);

		mkdirSync(join(repo, "pins"));
		writeFileSync(join(repo, "pins/tally.scenario"), "run true\n");
		expect(budget("finish")).toMatchObject({ code: 1, output: expect.stringContaining("data/huge.txt 5001 baseline") });
		expect(existsSync(join(repo, "pins"))).toBe(true);

		rmSync(join(repo, "data"), { recursive: true });
		expect(budget("record").code).toBe(0);
		expect(read("size-limits.txt")).toBe(raw.limits);
		commit();
		rejectDrift("finish", edited);
		rejectDrift("finish", raw.makefile);
		expect(budget("finish").code).toBe(0);
		expect(["budget.txt", ".basedpyright", "pins", "tools/budget.py"].filter((file) => existsSync(join(repo, file)))).toEqual([]);
		expect({ contracts: read(".importlinter"), limits: read("size-limits.txt"), makefile: read("Makefile") }).toEqual(raw);
		commit();
		expect(gates().code).toBe(0);
	},
	{ timeout: 240_000 },
);
