import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

export type Stage = {
	readonly name: string;
	readonly reads: readonly string[];
	readonly doneLine: string | null;
	readonly next: string | null;
};

export type Manifest = { readonly skill: string; readonly stages: readonly Stage[] };

export type Files = Readonly<Record<string, string>>;

export type StageKey = { readonly stage: string; readonly key: string; readonly files: Files };

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

const isNameOrNull = (value: unknown) => value === null || typeof value === "string";

const isStage = (value: unknown): value is Stage =>
	typeof value === "object" &&
	value !== null &&
	"name" in value &&
	typeof value.name === "string" &&
	"reads" in value &&
	Array.isArray(value.reads) &&
	value.reads.every((read) => typeof read === "string") &&
	"doneLine" in value &&
	isNameOrNull(value.doneLine) &&
	"next" in value &&
	isNameOrNull(value.next);

export const readManifest = (path: string): Manifest => {
	const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("skill" in parsed) ||
		typeof parsed.skill !== "string" ||
		!("stages" in parsed) ||
		!Array.isArray(parsed.stages) ||
		!parsed.stages.every(isStage)
	) {
		throw new Error(`${path} is not a manifest: it needs a skill path and stages of { name, reads, doneLine, next }.`);
	}
	return { skill: parsed.skill, stages: parsed.stages };
};

export const readsThrough = (manifest: Manifest, stage: string): readonly string[] => {
	const index = manifest.stages.findIndex(({ name }) => name === stage);
	if (index === -1) {
		throw new Error(`${stage} is not a stage. Stages: ${manifest.stages.map(({ name }) => name).join(", ")}.`);
	}
	return [...new Set(manifest.stages.slice(0, index + 1).flatMap(({ reads }) => reads))];
};

export const keyOf = (files: Files): string =>
	sha256(
		Object.keys(files)
			.toSorted()
			.map((path) => `${path}\t${files[path]}\n`)
			.join(""),
	);

export const hashFiles = (repo: string, patterns: readonly string[]): Files => {
	const files: Record<string, string> = {};
	for (const pattern of patterns) {
		const matched = [...new Bun.Glob(pattern).scanSync({ cwd: repo, dot: true, onlyFiles: true })];
		if (matched.length === 0) throw new Error(`${pattern} matches no file in ${repo}.`);
		for (const path of matched) files[path] = sha256(readFileSync(join(repo, path)));
	}
	return files;
};

export const stageKey = (manifest: Manifest, stage: string, repo: string): StageKey => {
	const files = hashFiles(repo, readsThrough(manifest, stage));
	return { stage, key: keyOf(files), files };
};

export const changedFiles = (before: Files, after: Files): readonly string[] =>
	[...new Set([...Object.keys(before), ...Object.keys(after)])]
		.filter((path) => before[path] !== after[path])
		.toSorted();

export const repoOf = (path: string): string => {
	const run = spawnSync("git", ["-C", dirname(path), "rev-parse", "--show-toplevel"], { encoding: "utf8" });
	if (run.status !== 0) throw new Error(`${path} is not inside a git repo, so pass --repo.`);
	return run.stdout.trim();
};

if (import.meta.main) {
	const usage = "usage: bun snapshot-key.ts <manifest> <stage> [--repo <dir>]";
	const { values, positionals } = parseArgs({ allowPositionals: true, options: { repo: { type: "string" } } });
	const [manifest, stage] = positionals;
	if (manifest === undefined || stage === undefined || positionals.length > 2) {
		process.stderr.write(`${usage}\n`);
		process.exit(2);
	}
	const repo = values.repo ?? repoOf(manifest);
	process.stdout.write(`${JSON.stringify(stageKey(readManifest(manifest), stage, repo), null, "\t")}\n`);
}
