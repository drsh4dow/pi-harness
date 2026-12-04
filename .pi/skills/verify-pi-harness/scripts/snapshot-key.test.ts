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
	for (const path of [
		"agent/skills/dunstify",
		"agent/skills/codebase-design",
		"agent/skills/no-comments",
		"agent/playbooks/autonomous-run.md",
	]) {
		cpSync(join(repo, path), join(copy, path), { recursive: true });
	}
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

test("S2's key changes when gates.md changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/references/gates.md");
	expect(after).not.toBe(before);
});

test("S2's key holds when only python.md changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/references/python.md");
	expect(after).toBe(before);
});

test("S4's key changes when a file only S2 reads changes", () => {
	const { before, after } = keyAfterEdit("S4", "agent/skills/codebase-design/SKILL.md");
	expect(after).not.toBe(before);
});

test("S2's key holds when a file only S4 reads changes", () => {
	const { before, after } = keyAfterEdit("S2", "agent/skills/dunstify/scripts/kit.ts");
	expect(after).toBe(before);
});

test("a stage's files are every file its earlier stages read", () => {
	const copy = copyOfRepo();
	const s2 = Object.keys(stageKey(manifest, "S2", copy).files);
	const s4 = Object.keys(stageKey(manifest, "S4", copy).files);
	expect(s4).toEqual(expect.arrayContaining([...s2, "agent/skills/dunstify/scripts/kit.ts"]));
	expect(s2).not.toContain("agent/skills/dunstify/scripts/kit.ts");
});

test("a read that matches no file fails instead of dropping out of the key", () => {
	const copy = copyOfRepo();
	rmSync(join(copy, "agent/skills/dunstify/references/gates.md"));
	expect(() => stageKey(manifest, "S2", copy)).toThrow("agent/skills/dunstify/references/gates.md matches no file");
});

test("an unknown stage fails with the stages there are", () => {
	expect(() => stageKey(manifest, "S3", copyOfRepo())).toThrow("Stages: S0, S2, S4, S5.");
});
