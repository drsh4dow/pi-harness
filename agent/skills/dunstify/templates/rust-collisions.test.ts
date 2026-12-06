import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

const kit = join(import.meta.dir, "rust");
const proofs = join(import.meta.dir, "fixtures", "rust", "collisions");
const kitFiles = ["rust-toolchain.toml", "clippy.toml", "no-comments.yml"];
const commentCheck = "no-comments";
const pairs = readdirSync(proofs).toSorted();

type Setting = string | { readonly level: string };
type Lints = Readonly<Record<"rust" | "clippy", Readonly<Record<string, Setting>>>>;

type Message = { readonly code: { readonly code: string } | null };
type CargoLine = { readonly reason: string; readonly manifest_path: string; readonly message?: Message };
type Match = { readonly ruleId: string; readonly file: string };

type Finding = { readonly crate: string; readonly rule: string };

let repo = "";
let ledger: Lints;
let collisions: Readonly<Record<string, string>> = {};
let findings: Finding[] = [];

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, stderr: done.stderr.toString(), stdout: done.stdout.toString() };
};

const jsonLines = (stdout: string): string[] => stdout.split("\n").filter((line) => line.startsWith("{"));

const packageOf = (crate: string): string => crate.replaceAll("/", "-");

const clippy = (): Finding[] => {
	const lint = run(["cargo", "clippy", "--workspace", "--all-targets", "--message-format=json"], repo);
	expect(lint.stderr).not.toContain("error:");
	expect(lint.code).toBe(0);
	return jsonLines(lint.stdout)
		.map((line): CargoLine => JSON.parse(line))
		.flatMap(({ reason, manifest_path, message }) =>
			reason === "compiler-message" && message?.code
				? [
						{
							crate: relative(repo, dirname(manifest_path)),
							rule: message.code.code.replace(/^clippy::/u, ""),
						},
					]
				: [],
		);
};

const comments = (): Finding[] => {
	const scan = run(["node_modules/.bin/ast-grep", "scan", "--rule", "no-comments.yml", "--json=stream", "crates"], repo);
	return jsonLines(scan.stdout)
		.map((line): Match => JSON.parse(line))
		.map(({ ruleId, file }) => ({ crate: file.slice(0, file.indexOf("/src/")), rule: ruleId }));
};

const levelOf = (lint: string): string | undefined => {
	const setting = ledger.rust[lint] ?? ledger.clippy[lint];
	return typeof setting === "object" ? setting.level : setting;
};

const writeCrate = (crate: string, source: string, off?: string) => {
	const lints = Object.fromEntries(
		Object.entries(ledger).map(([tool, table]) => [
			tool,
			off !== undefined && off in table ? { ...table, [off]: "warn" } : table,
		]),
	);
	cpSync(source, join(repo, crate, "src"), { recursive: true });
	writeFileSync(
		join(repo, crate, "Cargo.toml"),
		Bun.TOML.stringify({ lints, package: { edition: "2024", name: packageOf(crate), version: "0.1.0" } }),
	);
};

beforeAll(async () => {
	repo = mkdtempSync(join(tmpdir(), "dunstify-rust-collisions-"));
	for (const file of kitFiles) {
		cpSync(join(kit, file), join(repo, file));
	}
	const manifest = readFileSync(join(kit, "Cargo.toml"), "utf8");
	collisions = Object.fromEntries(
		[...manifest.matchAll(/^(\w+) = "allow" # collides with (.+)$/gmu)].map(([, lint = "", reason = ""]) => [lint, reason]),
	);
	const parsed: { default: { workspace: { lints: Lints } } } = await import(join(kit, "Cargo.toml"));
	ledger = parsed.default.workspace.lints;

	const crates: string[] = [];
	for (const pair of pairs) {
		const [off] = pair.split("--");
		for (const spelling of readdirSync(join(proofs, pair))) {
			const crate = join("crates", pair, spelling);
			writeCrate(crate, join(proofs, pair, spelling), off);
			crates.push(crate);
		}
	}
	writeFileSync(join(repo, "Cargo.toml"), Bun.TOML.stringify({ workspace: { members: crates, resolver: "3" } }));
	writeFileSync(join(repo, "package.json"), JSON.stringify({ dependencies: { "@ast-grep/cli": "0.51.3" } }));

	const install = run(["bun", "install"], repo);
	expect(install.stderr).not.toContain("error:");
	expect(install.code).toBe(0);
	findings = [...clippy(), ...comments()];
}, 600_000);

afterAll(() => {
	rmSync(repo, { force: true, recursive: true });
});

test("each rule the ledger turns off for a collision has its proof folder, and no other", () => {
	const proven = pairs.map((pair) => pair.split("--")[0]).toSorted();

	expect(proven).toEqual(Object.keys(collisions).toSorted());
});

test.each(pairs)("%s: every spelling fails a side once both sides are on", (pair) => {
	const sides = pair.split("--");
	const [off = "", ...kept] = sides;

	expect({ level: levelOf(off), off }).toEqual({ level: "allow", off });
	const named = kept.map((side) => (side === commentCheck ? "the comment check" : side));

	expect(named.filter((side) => !collisions[off]?.includes(side))).toEqual([]);
	for (const rule of kept.filter((side) => side !== commentCheck)) {
		expect({ level: levelOf(rule), rule }).not.toEqual({ level: "allow", rule });
	}

	const spellings = readdirSync(join(proofs, pair)).toSorted();

	expect(spellings.length).toBeGreaterThan(1);

	const failed = spellings.map((spelling) => {
		const crate = join("crates", pair, spelling);
		const rules = new Set(findings.filter((finding) => finding.crate === crate).map(({ rule }) => rule));
		return { sides: sides.filter((side) => rules.has(side)), spelling };
	});

	expect(failed.filter((spelling) => spelling.sides.length === 0)).toEqual([]);
});
