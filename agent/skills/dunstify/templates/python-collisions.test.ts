import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const kit = join(import.meta.dir, "python");
const fixtures = join(import.meta.dir, "fixtures", "python");
const proofs = join(fixtures, "collisions");
const fills: Record<string, string> = JSON.parse(readFileSync(join(fixtures, "sample-fills.json"), "utf8"));
const pairs = readdirSync(proofs).toSorted();
const formatter = "ruff-format";
const ruff = join(".venv", "bin", "ruff");
const astGrep = join(".venv", "bin", "ast-grep");
const longCall = 'LONGEST = max("first spelling", "second spelling", "third spelling", "fourth spelling", "fifth")\n';
const exploded = 'LONGEST = max(\n    "first spelling",\n    "second spelling",\n    "third spelling",\n    "fourth spelling",\n    "fifth",\n)\n';
const fixable = "import sys\nimport os\nfrom typing import List\n\nARGUMENTS: List[str] = list(sys.argv)\nSEPARATOR = os.sep + '/'\n";

type Diagnostic = { readonly code: string | null };
type Match = { readonly ruleId: string };

let repo = "";

const run = (command: string[]) => {
	const done = Bun.spawnSync(command, { cwd: repo, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, stderr: done.stderr.toString(), stdout: done.stdout.toString() };
};

const ruffCodes = (...args: string[]): string[] => {
	const diagnostics: Diagnostic[] = JSON.parse(run([ruff, "check", "--output-format", "json", ...args]).stdout);
	return diagnostics.map(({ code }) => code ?? "invalid-syntax").toSorted();
};

const fails = (side: string, file: string): boolean => {
	if (side === formatter) {
		return run([ruff, "format", "--check", file]).code === 1;
	}
	const rule = join("rules", `${side}.yml`);
	if (existsSync(join(kit, rule))) {
		const matches: Match[] = run([astGrep, "scan", "--rule", rule, "--json=stream", file])
			.stdout.split("\n")
			.filter((line) => line !== "")
			.map((line) => JSON.parse(line));
		return matches.some(({ ruleId }) => ruleId === side);
	}
	return ruffCodes("--select", side, file).length > 0;
};

beforeAll(() => {
	repo = mkdtempSync(join(tmpdir(), "dunstify-python-collisions-"));
	const pyproject = Object.entries(fills).reduce(
		(text, [token, value]) => text.replaceAll(token, value),
		readFileSync(join(kit, "pyproject.toml"), "utf8"),
	);
	expect(pyproject).not.toMatch(/<fill-[a-z-]+>/u);
	writeFileSync(join(repo, "pyproject.toml"), pyproject);
	cpSync(join(kit, "rules"), join(repo, "rules"), { recursive: true });
	cpSync(proofs, join(repo, "collisions"), { recursive: true });
	mkdirSync(join(repo, "src", "app"), { recursive: true });
	writeFileSync(join(repo, "src", "app", "__init__.py"), "");
	expect(run(["uv", "sync", "--quiet"])).toMatchObject({ code: 0 });
}, 120_000);

afterAll(() => {
	rmSync(repo, { force: true, recursive: true });
});

test("each rule the ledger turns off for a collision has its proof folder, and no other", () => {
	const ledgered = [...readFileSync(join(kit, "pyproject.toml"), "utf8").matchAll(/^\s*"([^"]+)",\s*# collision:/gmu)]
		.map(([, rule = ""]) => rule)
		.toSorted();

	expect(pairs.map((pair) => pair.split("--")[0]).toSorted()).toEqual(ledgered);
});

test.each(pairs)("%s: every spelling fails a side once both sides are on", (pair) => {
	const sides = pair.split("--");
	const spellings = readdirSync(join(proofs, pair)).toSorted();

	expect(spellings.length).toBeGreaterThan(1);

	const failed = spellings.map((spelling) => {
		const file = join("collisions", pair, spelling);
		return { sides: sides.filter((side) => fails(side, file)), spelling };
	});

	expect(failed.filter(({ sides: failedSides }) => failedSides.length === 0)).toEqual([]);
});

test("ruff format writes a long call COM812 rejects, and ruff check --fix then ruff format write one that passes both", () => {
	const file = join("src", "app", "long_call.py");
	writeFileSync(join(repo, file), longCall);

	expect(run([ruff, "format", file]).code).toBe(0);
	expect(fails("COM812", file)).toBe(true);

	run([ruff, "check", "--fix", file]);
	expect(run([ruff, "format", file]).code).toBe(0);
	expect(readFileSync(join(repo, file), "utf8")).toBe(exploded);
	expect(["COM812", formatter].filter((side) => fails(side, file))).toEqual([]);
});

test("ruff check --fix writes formatted code, and ruff format adds no violation the fix would leave", () => {
	const fixFirst = join("src", "app", "fix_first.py");
	const formatFirst = join("src", "app", "format_first.py");
	writeFileSync(join(repo, fixFirst), fixable);
	writeFileSync(join(repo, formatFirst), fixable);
	const raw = ruffCodes(fixFirst);

	expect(raw).toEqual(["I001", "Q000", "UP006", "UP035"]);
	expect(run([ruff, "check", "--fix", fixFirst]).code).toBe(0);
	expect(run([ruff, "format", "--check", fixFirst]).code).toBe(0);

	expect(run([ruff, "format", formatFirst]).code).toBe(0);
	expect(ruffCodes(formatFirst).filter((code) => !raw.includes(code))).toEqual([]);
	expect(run([ruff, "check", "--fix", formatFirst]).code).toBe(0);
	expect(readFileSync(join(repo, formatFirst), "utf8")).toBe(readFileSync(join(repo, fixFirst), "utf8"));
});
