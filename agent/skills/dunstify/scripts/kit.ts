import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const usage = "usage: bun kit.ts <language> <repo>";
const skill = join(import.meta.dir, "..");
const mergedFiles = new Set(["package.json", "tsconfig.json"]);
const gateScripts = ["file-size.sh", "width.sh", "expiry.sh", "markdown.sh"];
const generatedFiles = new Map([
	["src/registry.ts", "bun tools/registry.ts"],
	["src/app/registry.py", "uv run python tools/registry.py"],
	["src/features/mod.rs", "cargo run --quiet --package xtask --bin registry"],
]);

const fail = (message: string): never => {
	process.stderr.write(`${message}\n${usage}\n`);
	process.exit(2);
};

const isObject = (value: Json | undefined): value is { [key: string]: Json } =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const merge = (repo: Json | undefined, kit: Json): Json => {
	if (Array.isArray(repo) && Array.isArray(kit)) {
		return [...new Set([...repo, ...kit].map((item) => JSON.stringify(item)))].map((item): Json => JSON.parse(item));
	}
	if (isObject(repo) && isObject(kit)) {
		const merged = { ...repo };
		for (const [key, value] of Object.entries(kit)) {
			merged[key] = merge(repo[key], value);
		}
		return merged;
	}
	return kit;
};

const parse = (path: string): Json => Bun.JSONC.parse(readFileSync(path, "utf8")) as Json;

const place = (source: string, target: string, relative: string): string => {
	if (!existsSync(target)) {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, readFileSync(source));
		return `copied ${relative}`;
	}
	const writer = generatedFiles.get(relative);
	if (writer !== undefined) return `kept ${relative}: ${writer} writes it`;
	if (mergedFiles.has(relative)) {
		const current = parse(target);
		const merged = merge(current, parse(source));
		if (JSON.stringify(merged) === JSON.stringify(current)) return `same ${relative}`;
		writeFileSync(target, `${JSON.stringify(merged, null, "\t")}\n`);
		return `merged ${relative}`;
	}
	if (readFileSync(target).equals(readFileSync(source))) return `same ${relative}`;
	return `kept ${relative}: the repo has its own, so fold in ${source} by hand`;
};

const [language, repo] = process.argv.slice(2);
if (language === undefined || repo === undefined) fail("missing an argument.");
const templates = join(skill, "templates", language);
if (!existsSync(templates)) fail(`no kit for ${language} at ${templates}.`);
if (!existsSync(join(repo, ".git"))) fail(`${repo} is not the root of a git repo.`);

const kitFiles = [...new Bun.Glob("**/*").scanSync({ cwd: templates, dot: true })].toSorted();
const report = [
	...kitFiles.map((file) => place(join(templates, file), join(repo, file), file)),
	...gateScripts.map((script) =>
		place(join(skill, "scripts", script), join(repo, "tools", script), `tools/${script}`),
	),
];
process.stdout.write(`${report.join("\n")}\n`);
