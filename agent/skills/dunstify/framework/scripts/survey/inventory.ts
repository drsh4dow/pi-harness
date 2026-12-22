import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { env, visibleFiles } from "./repo.ts";

type Source = { path: string; text: string; isTest: boolean };

const tools = ["bun", "node", "pnpm", "python3", "uv", "rustc", "cargo", "make", "just", "turbo"];
const probe = (repo: string, name: string) => {
	const path = Bun.which(name);
	if (path === null) return { name, path, version: null };
	const run = spawnSync(path, ["--version"], {
		cwd: repo,
		encoding: "utf8",
		timeout: 2000,
		env: { ...env, COREPACK_ENABLE_NETWORK: "0", TURBO_TELEMETRY_DISABLED: "1" },
	});
	const version = run.status === 0 ? (run.stdout || run.stderr).trim().split("\n")[0] : null;
	return { name, path, version: version || null };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const object = (value: unknown) => (isRecord(value) ? value : {});
const strings = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const manifests = new Set(["package.json", "pyproject.toml", "Cargo.toml"]);
const project = (repo: string, path: string, pnpm: Map<string, string[]>) => {
	const body = readFileSync(join(repo, path), "utf8");
	const doc = object(path.endsWith(".json") ? JSON.parse(body) : Bun.TOML.parse(body));
	const pkg = object(doc.project ?? doc.package ?? doc);
	const dependencies = basename(path) === "Cargo.toml" ? doc : pkg;
	const workspace = object(doc.workspace ?? object(object(doc.tool).uv).workspace);
	const workspaces = doc.workspaces ?? workspace.members;
	const patterns = basename(path) === "package.json" ? pnpm.get(dirname(path)) : undefined;
	return {
		path,
		name: typeof pkg.name === "string" ? pkg.name : null,
		versions: pkg.engines ?? pkg["requires-python"] ?? pkg["rust-version"] ?? null,
		packageManager: doc.packageManager ?? null,
		commands: Object.keys(object(pkg.scripts)).sort(),
		dependencies: [
			...new Set(
				["dependencies", "devDependencies", "dev-dependencies", "peerDependencies"].flatMap((key) =>
					Array.isArray(dependencies[key]) ? strings(dependencies[key]) : Object.keys(object(dependencies[key])),
				),
			),
		].sort(),
		members: [
			...(patterns ?? strings(object(workspaces).packages ?? workspaces)),
			...strings(workspace.exclude).map((glob) => "!" + glob),
		],
	};
};

const workspace = (repo: string) => {
	const paths = visibleFiles(repo, ["."]);
	const pnpm = new Map<string, string[]>();
	for (const path of paths.filter((path) => basename(path) === "pnpm-workspace.yaml")) {
		const config = object(Bun.YAML.parse(readFileSync(join(repo, path), "utf8")));
		pnpm.set(dirname(path), strings(config.packages));
	}
	const projects = paths.filter((path) => manifests.has(basename(path))).map((path) => project(repo, path, pnpm));
	const groups = projects.filter((parent) => parent.members.length > 0);
	const packages = projects.map(({ path, ...metadata }) => {
		const memberOf = groups
			.filter((parent) => {
				if (basename(parent.path) !== basename(path)) return false;
				const prefix = dirname(parent.path) === "." ? "" : dirname(parent.path) + "/";
				if (!path.startsWith(prefix)) return false;
				const dir = dirname(path.slice(prefix.length));
				return (
					parent.members.some((glob) => !glob.startsWith("!") && new Bun.Glob(glob).match(dir)) &&
					!parent.members.some((glob) => glob.startsWith("!") && new Bun.Glob(glob.slice(1)).match(dir))
				);
			})
			.map((parent) => parent.path);
		return { path, ...metadata, memberOf };
	});
	const recipes = paths
		.filter((path) => ["makefile", "justfile"].includes(basename(path).toLowerCase()))
		.map((path) => {
			const text = readFileSync(join(repo, path), "utf8");
			const commands = [...text.matchAll(/^([\w-]+)(?: +[^:\n]+)?:(?!=)/gm)].map((match) => match[1]);
			return { path, commands };
		});
	return {
		packages,
		recipes,
		configs: paths.filter((path) => ["pnpm-workspace.yaml", "turbo.json", "turbo.jsonc"].includes(basename(path))),
	};
};

export const inventory = (repo: string, roots: string[], sources: Source[]) => {
	const copies = new Map<string, string[]>();
	const sourceRoots = new Set<string>();
	const testRoots = new Set<string>();
	for (const source of sources) {
		const root = roots.find((dir) => dir === "." || source.path.startsWith(`${dir}/`));
		if (root) (source.isTest ? testRoots : sourceRoots).add(root);
		if (source.isTest || !source.text.trim()) continue;
		const hash = createHash("sha256").update(source.text).digest("hex");
		const group = copies.get(hash) ?? [];
		group.push(source.path);
		copies.set(hash, group);
	}
	return {
		sourceRoots: [...sourceRoots],
		testRoots: [...testRoots],
		duplicateCandidates: [...copies.values()].filter((group) => group.length > 1),
		workspace: workspace(repo),
		tools: tools.map((name) => probe(repo, name)),
	};
};
