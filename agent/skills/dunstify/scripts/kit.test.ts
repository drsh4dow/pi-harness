import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const kit = join(import.meta.dir, "kit.ts");

const keptRegistry = (language: string, registry: string) => {
	const repo = mkdtempSync(join(tmpdir(), "kit-"));
	try {
		Bun.spawnSync(["git", "init", "-q"], { cwd: repo });
		mkdirSync(join(repo, dirname(registry)), { recursive: true });
		writeFileSync(join(repo, registry), "the repo's own registry\n");
		const done = Bun.spawnSync(["bun", kit, language, repo], { stderr: "pipe", stdout: "pipe" });
		const lines = done.stdout.toString().split("\n");
		return { code: done.exitCode, kept: lines.filter((line) => line.startsWith(`kept ${registry}`)) };
	} finally {
		rmSync(repo, { force: true, recursive: true });
	}
};

test("a registry the repo already has is kept with the command that writes it", () => {
	expect(keptRegistry("typescript", "src/registry.ts")).toEqual({
		code: 0,
		kept: ["kept src/registry.ts: bun tools/registry.ts writes it"],
	});
	expect(keptRegistry("python", "src/app/registry.py")).toEqual({
		code: 0,
		kept: ["kept src/app/registry.py: uv run python tools/registry.py writes it"],
	});
	expect(keptRegistry("rust", "src/features/mod.rs")).toEqual({
		code: 0,
		kept: ["kept src/features/mod.rs: cargo run --quiet --package xtask --bin registry writes it"],
	});
});
