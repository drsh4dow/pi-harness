import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const kit = join(import.meta.dir, "typescript");
const proofs = join(import.meta.dir, "fixtures", "typescript", "collisions");
const kitFiles = ["package.json", "oxlint.config.ts", "tsconfig.json", ".oxfmtrc.json"];
const formatter = "oxfmt";
const pairs = readdirSync(proofs).toSorted();

type Ledger = {
	readonly collisions: Readonly<Record<string, string>>;
	readonly narrowedCollisions: Readonly<Record<string, unknown>>;
	readonly default: { readonly rules?: Readonly<Record<string, unknown>> };
};

type Diagnostic = { readonly code: string; readonly filename: string };

let repo = "";
let ledger: Ledger;

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, stderr: done.stderr.toString(), stdout: done.stdout.toString() };
};

const sidesOf = (pair: string): string[] =>
	pair.split("--").map((side) => (side === formatter ? side : side.replace(".", "/")));

const ruleOf = (code: string): string => code.replace(/^(.+)\((.+)\)$/u, "$1/$2");

beforeAll(async () => {
	repo = mkdtempSync(join(tmpdir(), "dunstify-collisions-"));
	for (const file of kitFiles) {
		cpSync(join(kit, file), join(repo, file));
	}
	cpSync(join(kit, "tools"), join(repo, "tools"), { recursive: true });
	const install = run(["bun", "install"], repo);
	expect(install.stderr).not.toContain("error:");
	expect(install.code).toBe(0);
	ledger = await import(join(repo, "oxlint.config.ts"));
}, 120_000);

afterAll(() => {
	rmSync(repo, { force: true, recursive: true });
});

test("each rule the ledger turns off or narrows for a collision has its proof folder, and no other", () => {
	const proven = pairs.map((pair) => sidesOf(pair)[0]).toSorted();
	const ledgered = [...Object.keys(ledger.collisions), ...Object.keys(ledger.narrowedCollisions)].toSorted();

	expect(proven).toEqual(ledgered);
});

test.each(pairs)(
	"%s: every spelling fails a side once both sides are on",
	(pair) => {
		const [off = "", ...kept] = sidesOf(pair);
		const keptRules = kept.filter((side) => side !== formatter);

		for (const rule of keptRules) {
			expect({ rule, setting: ledger.default.rules?.[rule] }).not.toEqual({ rule, setting: "off" });
		}

		const folder = join("src", "collisions", pair);
		cpSync(join(proofs, pair), join(repo, folder), { recursive: true });
		const config = `${pair}.config.ts`;
		writeFileSync(
			join(repo, config),
			`import ledger from "./oxlint.config.ts";\n\nexport default { ...ledger, rules: { ...ledger.rules, ${JSON.stringify(off)}: "error" } };\n`,
		);

		const lint = run(["node_modules/.bin/oxlint", "-c", config, "--format=json", folder], repo);
		const { diagnostics }: { diagnostics: Diagnostic[] } = JSON.parse(lint.stdout);
		const spellings = readdirSync(join(proofs, pair)).toSorted();

		expect(spellings.length).toBeGreaterThan(1);

		const failed = spellings.map((spelling) => {
			const file = join(folder, spelling);
			const rules = diagnostics
				.filter((diagnostic) => diagnostic.filename === file)
				.map((diagnostic) => ruleOf(diagnostic.code));
			const formatted = kept.includes(formatter) && run(["node_modules/.bin/oxfmt", "--check", file], repo).code !== 0;
			const sides = [off, ...keptRules].filter((rule) => rules.includes(rule));

			return { sides: formatted ? [...sides, formatter] : sides, spelling };
		});

		expect(failed.filter(({ sides }) => sides.length === 0)).toEqual([]);
	},
	120_000,
);
