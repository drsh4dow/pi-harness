import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const kit = join(import.meta.dir, "kit.ts");

const keptRegistry = (language: string, registry: string): string[] => {
	const repo = mkdtempSync(join(tmpdir(), "kit-"));
	try {
		Bun.spawnSync(["git", "init", "-q"], { cwd: repo });
		mkdirSync(join(repo, dirname(registry)), { recursive: true });
		writeFileSync(join(repo, registry), "the repo's own registry\n");
		const output = Bun.spawnSync(["bun", kit, language, repo]).stdout.toString();
		return output.split("\n").filter((line) => line.startsWith(`kept ${registry}`));
	} finally {
		rmSync(repo, { force: true, recursive: true });
	}
};

test("a registry the repo already has is kept with the command that writes it", () => {
	expect(keptRegistry("typescript", "src/registry.ts")).toEqual([
		"kept src/registry.ts: bun tools/registry.ts writes it",
	]);
	expect(keptRegistry("python", "src/app/registry.py")).toEqual([
		"kept src/app/registry.py: uv run python tools/registry.py writes it",
	]);
});
