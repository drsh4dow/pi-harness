import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driftFixture } from "./budget-drift.ts";

const fixtures = join(import.meta.dir, "fixtures", "typescript");
const sample = join(fixtures, "sample");
const sampleExemptions = join(fixtures, "sample-exemptions.txt");
const noExemptions = "const approvedExemptions: readonly Exemption[] = [];\n";
const kit = join(import.meta.dir, "..", "scripts", "kit.ts");
const baselineFiles = ["budget.txt", "oxlint-suppressions.json", ".dependency-cruiser-known-violations.json"];
const scratch = mkdtempSync(join(tmpdir(), "dunstify-kit-"));
const repo = join(scratch, "repo");
const built = join(scratch, "built");

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, env: { ...process.env, XDG_CONFIG_HOME: cwd }, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, output: Bun.stripANSI(`${done.stdout.toString()}${done.stderr.toString()}`) };
};

const keptLines = (output: string) => output.split("\n").filter((line) => line.startsWith("kept "));

const kitOnSample = () => {
	cpSync(sample, repo, { recursive: true });
	run(["git", "init", "-q"], repo);

	const install = run(["bun", kit, "typescript", repo], repo);
	expect(install.code).toBe(0);
	expect(install.output).toContain("merged package.json");
	expect(JSON.parse(readFileSync(join(repo,"package.json"),"utf8")).devDependencies.zod).toBeUndefined();
	expect(keptLines(install.output)).toEqual(["kept src/registry.ts: bun tools/registry.ts writes it"]);
	const again = run(["bun", kit, "typescript", repo], repo).output;
	expect(again).not.toMatch(/^(copied|merged) /mu);
	expect(keptLines(again)).toEqual(keptLines(install.output));

	const ledger = join(repo, "oxlint.config.ts");
	const shipped = readFileSync(ledger, "utf8");
	expect(shipped).toContain(noExemptions);
	const inThirtyDays = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
	const exemptions = readFileSync(sampleExemptions, "utf8").replaceAll("UNTIL", inThirtyDays);
	writeFileSync(ledger, shipped.replace(noExemptions, exemptions));

	const prepared = run(["sh", "tools/prepare.sh"], repo);
	expect(prepared.code, prepared.output).toBe(0);
	expect(run(["bun", join(fixtures, "fill.ts"), repo, join(fixtures, "sample-fills.json")], repo).code).toBe(0);
	expect(run(["node_modules/.bin/oxfmt", "package.json", "tsconfig.json", "oxlint.config.ts"], repo).code).toBe(0);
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
	"the kit's check passes raw on the sample, and its gates test fails each gate on a fixture",
	() => {
		const check = run(["bun", "run", "check"], repo);
		expect(check, check.output).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });
	},
	{ timeout: 240_000 },
);

test(
	"only an approved Effect project can call Schema.Struct without new",
	async () => {
		expect(run(["bun", "add", "--exact", "effect@4.2.1"], repo).code).toBe(0);
		const shipped = readFileSync(join(repo, "oxlint.config.ts"), "utf8");
		const effect = shipped.replace("usesEffect = false", "usesEffect = true");
		const approve = (text: string) => text.replace("approveSchemaStruct = false", "approveSchemaStruct = true");
		const point = readFileSync(join(fixtures, "effect", "point.ts"), "utf8");
		const calls = ["S.Struct({})", "Schema.Widget()", "Make(1)", "Factory.Create(2)"];
		const points = ["src/point.ts", "src/point.test.ts"];
		const unrelated = ["src/calls.ts", "src/calls.test.ts"];
		for (const file of points) writeFileSync(join(repo, file), point);
		for (const file of unrelated) writeFileSync(join(repo, file), calls.join(";\n"));

		type Diagnostic = { code: string; filename: string; severity: string; labels: [{ span: { line: number } }] };
		const check = async (name: string, ledger: string, files: string[], lines: number[]) => {
			const config = `${name}.config.ts`;
			writeFileSync(join(repo, config), ledger);
			const result = await Bun.$`node_modules/.bin/oxlint -c ${config} --format=json ${files}`.cwd(repo).quiet().nothrow();
			const report: { diagnostics: Diagnostic[]; number_of_files: number } = result.json();
			expect(report.number_of_files).toBe(files.length);
			expect(result.exitCode).toBe(lines.length === 0 ? 0 : 1);
			const sites = report.diagnostics
				.filter((d) => d.code === "eslint(new-cap)" && d.severity === "error")
				.map((d) => `${d.filename}:${d.labels[0].span.line}`);
			expect(sites.toSorted()).toEqual(files.flatMap((file) => lines.map((line) => `${file}:${line}`)).toSorted());
		};
		await Promise.all([
			check("off", approve(shipped), points, [3]),
			check("unapproved", effect, points, [3]),
			check("approved", approve(effect), points, []),
			check("other", approve(effect), unrelated, [1, 2, 3, 4]),
		]);
	},
	{ timeout: 240_000 },
);

test(
	"Effect services, layers and tagged errors compose under the resolved project rules",
	() => {
		expect(run(["bun", "add", "--exact", "effect@4.2.1"], repo).code).toBe(0);
		const grid = "src/features/grid";
		cpSync(join(fixtures, "effect"), join(repo, grid), { recursive: true });
		const ledger = readFileSync(join(repo, "oxlint.config.ts"), "utf8")
			.replace("usesEffect = false", "usesEffect = true")
			.replace("approveSchemaStruct = false", "approveSchemaStruct = true");
		writeFileSync(join(repo, "oxlint.config.ts"), ledger);
		const lint = (...args: string[]) => run(["node_modules/.bin/oxlint", "--format=json", ...args], repo);
		const unapproved = lint(grid);
		expect(unapproved.code).toBe(1);
		const sites = JSON.parse(unapproved.output).diagnostics.map(({ code, filename }: { code: string; filename: string }) => `${filename}: ${code}`);
		expect(sites.toSorted()).toEqual([
			`${grid}/grid.ts: eslint(new-cap)`,
			`${grid}/missing-point.ts: eslint(new-cap)`,
			`${grid}/missing-point.ts: unicorn(throw-new-error)`,
		]);

		const approved = "effect.config.ts";
		cpSync(join(fixtures, approved), join(repo, approved));
		const clean = lint("-c", approved, grid);
		expect(clean.code, clean.output).toBe(0);
		expect(JSON.parse(clean.output)).toMatchObject({ diagnostics: [], number_of_files: 3 });

		const result = run(["bun", "-e", `
			import { Effect } from "effect";
			import { Grid, origin } from "./${grid}/grid.ts";
			import { MissingPoint } from "./${grid}/missing-point.ts";
			const missing = Effect.gen(function* () {
				const grid = yield* Grid;
				return yield* grid.lookup(-1);
			}).pipe(Effect.provide(Grid.layer), Effect.flip);
			console.log(JSON.stringify([Effect.runSync(origin), Effect.runSync(missing) instanceof MissingPoint]));
		`], repo);
		expect(result.code, result.output).toBe(0);
		expect(JSON.parse(result.output)).toEqual([{ column: 0, row: 0 }, true]);

		const manual = `${grid}/manual.ts`;
		writeFileSync(join(repo, manual), 'export const failure = { _tag: "MissingPoint", row: 0 };\n');
		const rejected = lint("-c", approved, manual);
		expect(rejected.code).toBe(1);
		expect(rejected.output).toContain("anti-slop-effect(no-manual-tagged-construction)");
	},
	{ timeout: 240_000 },
);

test(
	"an exemption on an owner's file keeps that owner's API allowed there and still bans the other owners' APIs",
	() => {
		const store = "src/client/links-store/index.ts";
		writeFileSync(join(repo, store), `${readFileSync(join(repo, store), "utf8")}\nexport const probe = fetch;\n`);
		const lint = run(["node_modules/.bin/oxlint", store], repo);
		const reports = (use: string) => lint.output.split("\n").filter((line) => line.includes(`Call ${use}`)).length;
		expect({ code: lint.code, fetch: reports("isReachable"), store: reports("readLinks or addLink") }).toEqual({
			code: 1,
			fetch: 1,
			store: 0,
		});
	},
	{ timeout: 240_000 },
);

test(
	"tools/budget.ts records a baseline that only falls, and finish refuses while a count is left, then deletes the baseline and restores the raw gates",
	() => {
		const read = (file: string) => readFileSync(join(repo, file), "utf8");
		const plant = (file: string, text: string) => {
			writeFileSync(join(repo, file), text);
			expect(run(["node_modules/.bin/oxfmt", file], repo).code).toBe(0);
		};
		const gates = () => run(["bun", "run", "gates"], repo);
		const budget = (...verb: string[]) => run(["bun", "tools/budget.ts", ...verb], repo);
		const rawManifest = read("package.json");
		const rejectDrift = driftFixture(repo, "package.json", [...baselineFiles, "size-limits.txt", "pins/links.scenario", "tools/budget.ts"], budget);
		const rawLimits = read("size-limits.txt");
		plant("src/planted.ts", '// planted\nexport * from "#src/features/links/route.ts";\n\ndebugger;\n');
		mkdirSync(join(repo, "data"));
		writeFileSync(join(repo, "data/huge.txt"), "x".repeat(20_001));

		rejectDrift("record", rawManifest.replace("ast-grep scan", "ast-grep changed"));
		expect(budget("record").code).toBe(0);
		const { scripts } = JSON.parse(read("package.json"));
		expect(scripts.check).toBe("node tools/workspace.ts check");
		expect(scripts.gates).toBe("node tools/workspace.ts gates");
		expect(scripts["native-gates"]).toEndWith("&& bun run native-analysis");
		expect(scripts["native-analysis"]).toBe("bun tools/registry.ts --check && bun tools/budget.ts");
		expect(read("size-limits.txt")).toBe(`${rawLimits}data/huge.txt 5001 baseline\n`);
		expect(read("budget.txt")).toBe("src/planted.ts no-comments 1\n");
		expect(read("oxlint-suppressions.json")).toContain('"no-debugger"');
		expect(read(".dependency-cruiser-known-violations.json")).toContain('"name": "edge-file"');
		expect(run(["bun", "run", "check"], repo)).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });

		const recorded = baselineFiles.map((file) => read(file));
		plant("src/planted-two.ts", "debugger;\n");
		expect(gates().code).not.toBe(0);
		expect(budget("record")).toMatchObject({ code: 1, output: expect.stringContaining("record only lowers the baseline") });
		expect(baselineFiles.map((file) => read(file))).toEqual(recorded);

		rmSync(join(repo, "src/planted.ts"));
		rmSync(join(repo, "src/planted-two.ts"));
		const edited = read("package.json").replace("bun tools/budget.ts", "bun tools/budget.ts --changed");
		rejectDrift("record", edited);
		expect(gates()).toMatchObject({ code: 1, output: expect.stringContaining("Run bun tools/budget.ts record") });
		expect(budget("record").code).toBe(0);
		expect(baselineFiles.map((file) => read(file).trim())).toEqual(["", "{}", "[]"]);

		mkdirSync(join(repo, "pins"));
		writeFileSync(join(repo, "pins/links.scenario"), "run true\n");
		expect(budget("finish")).toMatchObject({ code: 1, output: expect.stringContaining("data/huge.txt 5001 baseline") });
		expect(existsSync(join(repo, "pins"))).toBe(true);

		rmSync(join(repo, "data"), { recursive: true });
		expect(budget("record").code).toBe(0);
		expect(read("size-limits.txt")).toBe(rawLimits);
		rejectDrift("finish", edited);
		rejectDrift("finish", rawManifest);
		expect(budget("finish").code).toBe(0);
		expect([...baselineFiles, "pins", "tools/budget.ts"].filter((file) => existsSync(join(repo, file)))).toEqual([]);
		expect(read("package.json")).toBe(rawManifest);
		expect(gates().code).toBe(0);
	},
	{ timeout: 240_000 },
);
