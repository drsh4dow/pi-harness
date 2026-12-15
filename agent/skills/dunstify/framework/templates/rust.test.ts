import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { driftFixture } from "./budget-drift.ts";

const fixtures = join(import.meta.dir, "fixtures", "rust");
const sample = join(fixtures, "sample");
const kit = join(import.meta.dir, "..", "scripts", "kit.ts");
const cache = join(tmpdir(), "dunstify-rust-kit");
const astGrep = join(cache, "ast-grep");
const scratch = mkdtempSync(join(tmpdir(), "dunstify-rust-kit-"));
const repo = join(scratch, "repo");
const built = join(scratch, "built");
const env = {
	...process.env,
	CARGO_TARGET_DIR: join(cache, "target"),
	PATH: `${join(astGrep, "node_modules", ".bin")}:${process.env.PATH}`,
};
const rawSteps =
	"    ast-grep scan --rule boundaries.yml src xtask\n    ast-grep scan --rule no-comments.yml src xtask\n    cargo clippy --workspace --all-targets -- -D warnings\n";
const budgetStep = "    cargo run --quiet --package xtask --bin budget\n";
const budgetDependency = 'serde_json = "1.0.154"\n';
const gateCases = [
	"format_rejects_unformatted_code",
	"the_ceiling_rejects_a_restriction_lint",
	"types_reject_a_mismatched_type",
	"visibility_rejects_a_path_past_an_edge_file",
	"boundaries_reject_each_import_the_map_forbids",
	"bans_reject_every_spelling_of_each_api",
	"the_comment_check_rejects_every_comment_but_a_license_header",
	"file_size_rejects_a_file_over_5000_tokens",
	"width_rejects_a_folder_over_20_entries",
	"the_registry_rejects_a_feature_it_does_not_list",
	"expiry_rejects_an_exception_past_its_date",
	"expiry_rejects_an_exception_more_than_90_days_out",
	"markdown_rejects_a_stray_markdown_file",
	"tests_reject_a_failing_test",
	"every_placeholder_from_the_kit_is_filled",
];

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, env, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, output: Bun.stripANSI(`${done.stdout.toString()}${done.stderr.toString()}`) };
};

const keptLines = (output: string) => output.split("\n").filter((line) => line.startsWith("kept "));

beforeAll(() => {
	if (existsSync(join(astGrep, "node_modules", ".bin", "ast-grep"))) return;
	mkdirSync(astGrep, { recursive: true });
	writeFileSync(
		join(astGrep, "package.json"),
		JSON.stringify({ dependencies: { "@ast-grep/cli": "0.51.3" }, trustedDependencies: ["@ast-grep/cli"] }),
	);
	expect(run(["bun", "install"], astGrep).code).toBe(0);
});

const kitOnSample = () => {
	cpSync(sample, repo, { recursive: true });
	run(["git", "init", "-q"], repo);

	const install = run(["bun", kit, "rust", repo], repo);
	expect(install.code).toBe(0);
	const foldIn = (file: string) => `kept ${file}: the repo has its own, so fold in ${join(import.meta.dir, "rust", file)} by hand`;
	const kept = [
		foldIn("src/client/mod.rs"),
		"kept src/features/mod.rs: cargo run --quiet --package xtask --bin registry writes it",
		foldIn("src/main.rs"),
		foldIn("src/primitives/mod.rs"),
	];
	expect(keptLines(install.output)).toEqual(kept);
	const again = run(["bun", kit, "rust", repo], repo).output;
	expect(again).not.toMatch(/^(copied|merged) /mu);
	expect(keptLines(again)).toEqual(kept);

	const fills: Record<string, string> = JSON.parse(readFileSync(join(fixtures, "sample-fills.json"), "utf8"));
	const holding = () => run(["git", "grep", "--untracked", "-l", "-E", "<fill-[a-z-]+>"], repo).output.split("\n").filter(Boolean);
	for (const file of holding()) {
		const text = Object.entries(fills).reduce((filled, [token, value]) => filled.replaceAll(token, value), readFileSync(join(repo, file), "utf8"));
		writeFileSync(join(repo, file), text);
	}
	expect(holding()).toEqual([]);
	expect(run(["bun", "install", "--ignore-scripts"], repo)).toMatchObject({ code: 0 });
	expect(run(["cargo", "deny", "fetch"], repo)).toMatchObject({ code: 0 });
	run(["git", "add", "-A"], repo);
};

beforeAll(() => {
	kitOnSample();
	expect(run(["cp", "-a", repo, built], scratch).code).toBe(0);
}, 600_000);

beforeEach(() => {
	rmSync(repo, { force: true, recursive: true });
	expect(run(["cp", "-a", built, repo], scratch).code).toBe(0);
});

afterAll(() => {
	rmSync(scratch, { force: true, recursive: true });
});

test(
	"the kit's check passes raw on the sample, and its gate test fails each gate on its fixture",
	() => {
		const { code, output } = run(["just", "check"], repo);
		const failing = gateCases.filter((name) => !output.includes(`test cases::${name} ... ok`));
		expect({ code, failing }, output).toEqual({ code: 0, failing: [] });
	},
	{ timeout: 600_000 },
);

test(
	"the budget script records a baseline that only falls, and finish refuses while a count is left, then deletes the baseline and restores the raw gates",
	() => {
		const read = (file: string) => readFileSync(join(repo, file), "utf8");
		const gates = () => run(["just", "gates"], repo);
		const budget = (...verb: string[]) => run(["cargo", "run", "--quiet", "--package", "xtask", "--bin", "budget", "--", ...verb], repo);
		const planted = "src/primitives/text.rs";
		const rawJustfile = read("justfile");
		const rejectDrift = driftFixture(repo, "justfile", ["budget.txt", "size-limits.txt", "pins/notes.scenario", "xtask/Cargo.toml", "xtask/src/bin/budget.rs"], budget);
		const rawLimits = read("size-limits.txt");
		const rawXtask = read("xtask/Cargo.toml");
		const rawPlanted = read(planted);
		writeFileSync(join(repo, planted), `${rawPlanted}\n// planted\n#[allow(dead_code)]\npub(crate) fn planted() {\n    dbg!(1_u8);\n}\n`);
		mkdirSync(join(repo, "data"));
		writeFileSync(join(repo, "data/huge.txt"), "x".repeat(20_001));

		rejectDrift("record", rawJustfile.replace("ast-grep scan", "ast-grep changed"));
		expect(budget("record").code).toBe(0);
		expect(read("justfile")).toBe(rawJustfile.replace(rawSteps, budgetStep));
		expect(read("size-limits.txt")).toBe(`${rawLimits}data/huge.txt 5001 baseline\n`);
		const recorded = read("budget.txt");
		for (const rule of ["no-comments", "lint-levels-live-in-cargo-toml", "clippy::dbg_macro"]) {
			expect(recorded).toContain(`${planted} ${rule} 1\n`);
		}
		expect(gates().code).toBe(0);

		writeFileSync(join(repo, planted), `${read(planted)}// planted again\n`);
		expect(gates()).toMatchObject({ code: 1, output: expect.stringContaining(`${planted} no-comments: 2 found, budget.txt allows 1.`) });
		expect(budget("record")).toMatchObject({ code: 1, output: expect.stringContaining("record only lowers the baseline, so it wrote nothing") });
		expect(read("budget.txt")).toBe(recorded);

		writeFileSync(join(repo, planted), rawPlanted);
		const edited = read("justfile").replace("cargo run --quiet --package xtask --bin budget", "cargo run --quiet --package xtask --bin budget --changed");
		rejectDrift("record", edited);
		expect(gates()).toMatchObject({
			code: 1,
			output: expect.stringContaining("Run cargo run --quiet --package xtask --bin budget -- record and commit the lower baseline."),
		});
		expect(budget("record").code).toBe(0);
		expect(read("budget.txt")).toBe("");

		mkdirSync(join(repo, "pins"));
		writeFileSync(join(repo, "pins/notes.scenario"), "run true\n");
		expect(budget("finish")).toMatchObject({ code: 1, output: expect.stringContaining("data/huge.txt 5001 baseline") });
		expect(existsSync(join(repo, "pins"))).toBe(true);

		rmSync(join(repo, "data"), { recursive: true });
		expect(budget("record").code).toBe(0);
		expect(read("size-limits.txt")).toBe(rawLimits);
		rejectDrift("finish", edited);
		rejectDrift("finish", rawJustfile);
		expect(budget("finish").code).toBe(0);
		expect(["budget.txt", "pins", "xtask/src/bin/budget.rs"].filter((file) => existsSync(join(repo, file)))).toEqual([]);
		expect(read("justfile")).toBe(rawJustfile);
		expect(read("xtask/Cargo.toml")).toBe(rawXtask.replace(budgetDependency, ""));
		expect(gates()).toMatchObject({ code: 0, output: expect.stringContaining("cargo clippy --workspace --all-targets -- -D warnings") });
	},
	{ timeout: 600_000 },
);
