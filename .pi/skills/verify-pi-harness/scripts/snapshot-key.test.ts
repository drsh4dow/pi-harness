import { afterEach, expect, test } from "bun:test";
import { appendFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readManifest, stageKey } from "./snapshot-key.ts";

const repo = join(import.meta.dir, "..", "..", "..", "..");
const manifest = readManifest(join(import.meta.dir, "..", "evals", "dunstify.json"));
const copies: string[] = [];

const copyOfRepo = () => {
	const copy = mkdtempSync(join(tmpdir(), "snapshot-key-"));
	copies.push(copy);
	cpSync(join(repo, manifest.skill), join(copy, manifest.skill), { recursive: true });
	return copy;
};

const keyAfterEdit = (stage: string, path: string) => {
	const copy = copyOfRepo();
	const before = stageKey(manifest, stage, copy).key;
	appendFileSync(join(copy, path), "\nedited\n");
	return { before, after: stageKey(manifest, stage, copy).key };
};

afterEach(() => {
	for (const copy of copies.splice(0)) rmSync(copy, { recursive: true, force: true });
});

test("S2's key changes when the installed Dunstify version changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/framework/VERSION");
	expect(after).not.toBe(before);
});

test("S2 covers the Alchemy probe and shared Nx inputs", () => {
	const { files } = stageKey(manifest, "S2", copyOfRepo());
	for (const path of ["examples/alchemy/alchemy.run.ts", "nx.json", "tools/verify-workspace.ts"]) {
		expect(files[`agent/skills/dunstify/framework/${path}`]).toBeDefined();
	}
});

test("S2's key holds when only migrate.md changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/migrate.md");
	expect(after).toBe(before);
});

test("S4's key changes when a file only S2 reads changes", () => {
	const { before, after } = keyAfterEdit("S4", "agent/skills/dunstify/roles/stack-scout.md");
	expect(after).not.toBe(before);
});

test("S2's key holds when a file only S4 reads changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/roles/base-builder.md");
	expect(after).toBe(before);
});

test("a stage's files are every file its earlier stages read", () => {
	const copy = copyOfRepo();
	const s2 = Object.keys(stageKey(manifest, "S2", copy).files);
	const s4 = Object.keys(stageKey(manifest, "S4", copy).files);
	expect(s4).toEqual(expect.arrayContaining([...s2, "agent/skills/dunstify/roles/base-builder.md"]));
	expect(s2).not.toContain("agent/skills/dunstify/roles/base-builder.md");
});

test("a read that matches no file fails instead of dropping out of the key", () => {
	const copy = copyOfRepo();
	const path = "agent/skills/dunstify/framework/SPECIFICATION.md";
	rmSync(join(copy, path));
	expect(() => stageKey(manifest, "S2", copy)).toThrow(`${path} matches no file`);
});

test("an unknown stage fails with the stages there are", () => {
	expect(() => stageKey(manifest, "S3", copyOfRepo())).toThrow("Stages: S0, S2, S4, S5.");
});
