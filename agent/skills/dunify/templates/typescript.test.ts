import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sample = join(import.meta.dir, "fixtures", "typescript", "sample");
const sampleExemptions = join(import.meta.dir, "fixtures", "typescript", "sample-exemptions.txt");
const noExemptions = "const approvedExemptions: readonly Exemption[] = [];\n";
const kit = join(import.meta.dir, "..", "scripts", "kit.ts");

const run = (command: string[], cwd: string) => {
	const done = Bun.spawnSync(command, { cwd, env: { ...process.env, XDG_CONFIG_HOME: cwd }, stderr: "pipe", stdout: "pipe" });
	return { code: done.exitCode, output: `${done.stdout.toString()}${done.stderr.toString()}` };
};

test(
	"the kit's check passes raw on the sample, and its gates test fails each gate on a fixture",
	() => {
		const repo = mkdtempSync(join(tmpdir(), "dunify-kit-"));
		try {
			cpSync(sample, repo, { recursive: true });
			run(["git", "init", "-q"], repo);

			const install = run(["bun", kit, "typescript", repo], repo);
			expect(install.code).toBe(0);
			expect(install.output).toContain("merged package.json");
			expect(run(["bun", kit, "typescript", repo], repo).output).not.toMatch(/^(copied|merged|kept) /mu);

			const ledger = join(repo, "oxlint.config.ts");
			const shipped = readFileSync(ledger, "utf8");
			expect(shipped).toContain(noExemptions);
			const inThirtyDays = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
			const exemptions = readFileSync(sampleExemptions, "utf8").replace("UNTIL", inThirtyDays);
			writeFileSync(ledger, shipped.replace(noExemptions, exemptions));

			expect(run(["bun", "install"], repo).code).toBe(0);
			expect(run(["node_modules/.bin/oxfmt", "package.json", "tsconfig.json", "oxlint.config.ts"], repo).code).toBe(0);
			run(["git", "add", "-A"], repo);

			const check = run(["bun", "run", "check"], repo);
			expect(check).toMatchObject({ code: 0, output: expect.stringContaining(" 0 fail") });
		} finally {
			rmSync(repo, { force: true, recursive: true });
		}
	},
	{ timeout: 240_000 },
);
