import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const usage = "usage: bun kit.ts <language> <repo>";
const root = join(import.meta.dir, "..");
const mergedFiles = new Set(["package.json", "tsconfig.json"]);
const gateScripts = ["file-size.sh", "width.sh", "expiry.sh", "markdown.sh", "prepare.sh", "discovery.sh"];
const generatedFiles = new Map([
	["src/registry.ts", "bun tools/registry.ts"],
	["src/app/registry.py", "uv run python tools/registry.py"],
	["src/features/mod.rs", "cargo run --quiet --package xtask --bin registry"],
]);

function fail(message: string): never {
	process.stderr.write(`${message}\n${usage}\n`);
	process.exit(2);
}

const isObject = (value: Json | undefined): value is { [key: string]: Json } =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const merge = (repo: Json | undefined, kit: Json): Json | undefined => {
	if (repo === undefined) return kit;
	if (!isObject(repo) || !isObject(kit)) return JSON.stringify(repo) === JSON.stringify(kit) ? repo : undefined;
	const merged = { ...repo };
	for (const [key, value] of Object.entries(kit)) {
		const combined = merge(repo[key], value);
		if (combined === undefined) return undefined;
		merged[key] = combined;
	}
	return merged;
};

const readConfig = (target: string): Json | undefined => {
	try {
		return JSON.parse(readFileSync(target, "utf8"));
	} catch (error) {
		if (error instanceof SyntaxError) return undefined;
		throw error;
	}
};

const declaresEffect = (manifest: Json | undefined) =>
	isObject(manifest) && ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((field) => {
		const deps = manifest[field];
		return isObject(deps) && typeof deps.effect === "string";
	});

const mergeConfig = (source: string, target: string, relative: string): string | undefined => {
	const current = readConfig(target);
	if (current === undefined) return undefined;
	const defaults: Json = JSON.parse(readFileSync(source, "utf8"));
	if (relative === "package.json" && isObject(current) && isObject(current.dependencies) && isObject(defaults) && isObject(defaults.devDependencies)) {
		for (const [name, version] of Object.entries(defaults.devDependencies)) {
			if (!Object.hasOwn(current.dependencies, name)) continue;
			if (current.dependencies[name] !== version) return undefined;
			delete defaults.devDependencies[name];
		}
	}
	const merged = merge(current, defaults);
	if (merged === undefined) return undefined;
	if (JSON.stringify(merged) === JSON.stringify(current)) return `same ${relative}`;
	if (hasKitFiles) return undefined;
	const temporary = `${target}.${crypto.randomUUID()}`;
	writeFileSync(temporary, `${JSON.stringify(merged, null, "\t")}\n`, { flag: "wx", mode: lstatSync(target).mode });
	try {
		renameSync(temporary, target);
	} finally {
		rmSync(temporary, { force: true });
	}
	return `merged ${relative}`;
};

const place = (source: string, target: string, relative: string): string => {
	const extra = relative === "AGENTS.md" && usesEffect ? join(root, "templates/effect-agents.md") : undefined;
	const content = extra ? Buffer.concat([readFileSync(source), Buffer.from("\n"), readFileSync(extra)]) : readFileSync(source);
	if (!existsSync(target)) {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content, { flag: "wx" });
		return `copied ${relative}`;
	}
	const writer = generatedFiles.get(relative);
	if (writer !== undefined) return `kept ${relative}: ${writer} writes it`;
	if (mergedFiles.has(relative)) {
		const result = mergeConfig(source, target, relative);
		if (result !== undefined) return result;
	}
	if (readFileSync(target).equals(content)) return `same ${relative}`;
	const guidance = extra ? `${source} and ${extra} (merge the Effect section once)` : source;
	return `kept ${relative}: the repo has its own, so fold in ${guidance} by hand`;
};

const [language, repo] = process.argv.slice(2);
if (language === undefined || repo === undefined) fail("missing an argument.");
const templates = join(root, "templates", language);
if (!["typescript", "python", "rust"].includes(language) || !existsSync(templates)) fail(`no kit for ${language} at ${templates}.`);
if (!existsSync(join(repo, ".git"))) fail(`${repo} is not the root of a git repo.`);

const kitFiles = [...new Bun.Glob("**/*").scanSync({ cwd: templates, dot: true })].toSorted();
const gates = gateScripts.map((script) => ({ source: join(root, "scripts", script), file: `tools/${script}` }));
const entries = [
	...kitFiles.map((file) => ({ source: join(templates, file), file })),
	...gates,
	{ source: join(root, "tools/verify-workspace.ts"), file: "tools/verify-workspace.ts" },
];
for (const { file } of entries) {
	const destination = join(repo, file);
	let target = repo;
	for (const part of file.split("/")) {
		target = join(target, part);
		const entry = lstatSync(target, { throwIfNoEntry: false });
		if (!entry) break;
		if (target === destination ? !entry.isFile() : !entry.isDirectory()) fail(`unsafe kit target: ${target}`);
	}
}
const manifest = join(repo, "package.json");
const usesEffect = language === "typescript" && existsSync(manifest) && declaresEffect(readConfig(manifest));
const hasKitFiles = entries.some(({ file }) => file !== ".gitignore" && !mergedFiles.has(file) && !generatedFiles.has(file) && existsSync(join(repo, file)));
const report = entries.map(({ source, file }) => place(source, join(repo, file), file));
process.stdout.write(`${report.join("\n")}\n`);
