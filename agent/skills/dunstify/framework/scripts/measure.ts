import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { basename, join, posix } from "node:path";
import { parseArgs } from "node:util";

import type { JavaScriptLoader } from "bun";

type Options = { repo: string; roots: string[]; ceiling: Ceiling | undefined; commands: string[] };
type Ceiling = { dir: string; config: string };
type SourceFile = { path: string; module: string; lines: number; isTest: boolean; text: string };
type Module = { path: string; lines: number; files: number; commits90d: number };
type ImportEdge = { from: string; to: string; imports: number };
type PythonImport = { module: string; names: string[]; level: number };
type PythonFacts = { imports: PythonImport[]; proseLines: number };
type ImportContext = {
	repo: string;
	byPath: Map<string, SourceFile>;
	byName: Map<string, SourceFile>;
	python: Map<string, PythonFacts>;
};
type RuleCounts = Map<string, number>;
type SubpathImports = Map<string, string>;
type UnstableRule = { rule: string; counts: [number, number] };
type Run = { command: string; exitCode: number; seconds: number };

const usage = "usage: bun measure.ts <repo> [--root <dir>]... [--ceiling <dir>] [--run <command>]...";
const sourceExtensions = new Set([
	".ts",
	".tsx",
	".mts",
	".cts",
	".js",
	".jsx",
	".mjs",
	".cjs",
	".py",
	".rs",
	".go",
	".java",
	".kt",
	".swift",
	".rb",
	".c",
	".h",
	".cc",
	".cpp",
	".hpp",
	".cs",
]);
const scriptLoaders = new Map<string, JavaScriptLoader>([
	[".ts", "ts"],
	[".mts", "ts"],
	[".cts", "ts"],
	[".tsx", "tsx"],
	[".js", "jsx"],
	[".jsx", "jsx"],
	[".mjs", "jsx"],
	[".cjs", "jsx"],
]);
const resolutionSuffixes = [
	"",
	".ts",
	".tsx",
	".mts",
	".cts",
	".js",
	".jsx",
	".mjs",
	".cjs",
	"/index.ts",
	"/index.tsx",
	"/index.js",
	"/index.jsx",
];
const typescriptTwins = new Map([
	[".js", [".ts", ".tsx"]],
	[".jsx", [".tsx"]],
	[".mjs", [".mts"]],
	[".cjs", [".cts"]],
]);
const hashComment = /#[^\n]*/g;
const slashComment = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g;
const prSubject = /^Merge pull request #\d+|\(#\d+\)$/;
const revertSubject = /^Revert "|^revert(\(.+\))?!?:/;
const pythonFactsScript = join(import.meta.dir, "python-facts.py");
const ceilingConfigs = ["oxlint.config.ts", ".oxlintrc.json"];
const typeAwareLinters = ["tsrs-lint", "tsgolint"];
const fileCap = 5000;
const bytesPerToken = 4;
const lockfile =
	/^(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|uv\.lock|poetry\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/;
const folderCap = 20;
const recentWindow = "90 days ago";

class UsageError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isDirectory = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

const repoEnv = (): NodeJS.ProcessEnv => {
	const localVars = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).stdout.split("\n");
	const env = { ...process.env };
	for (const name of localVars) {
		delete env[name];
	}
	return env;
};

const env = repoEnv();

const git = (repo: string, args: string[]) => {
	const run = spawnSync("git", ["--literal-pathspecs", ...args], {
		cwd: repo,
		env,
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
	const noMatch = args[0] === "grep" && run.status === 1;
	if (run.status !== 0 && !noMatch) throw new Error(`git ${args.join(" ")} failed in ${repo}: ${run.stderr}`);
	return run.stdout;
};

const parseFlags = (argv: string[]) => {
	try {
		return parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				root: { type: "string", multiple: true },
				ceiling: { type: "string" },
				run: { type: "string", multiple: true },
			},
		});
	} catch (error) {
		throw new UsageError(error instanceof Error ? error.message : String(error), { cause: error });
	}
};

const parseOptions = (argv: string[]): Options => {
	const { values, positionals } = parseFlags(argv);
	const [repo, ...extra] = positionals;
	if (repo === undefined || extra.length > 0) throw new UsageError("Name one repo.");
	if (!isDirectory(repo) || spawnSync("git", ["rev-parse"], { cwd: repo, env }).status !== 0) {
		throw new UsageError(`${repo} is not a git repository.`);
	}
	const roots = (values.root ?? ["src"]).map((root) => posix.normalize(root).replace(/(.)\/+$/, "$1"));
	for (const root of roots) {
		if (posix.isAbsolute(root) || root.startsWith("..") || !isDirectory(join(repo, root)))
			throw new UsageError(`${root} is not a folder in ${repo}.`);
	}
	return {
		repo,
		roots,
		ceiling: values.ceiling === undefined ? undefined : parseCeiling(values.ceiling),
		commands: values.run ?? [],
	};
};

const parseCeiling = (dir: string): Ceiling => {
	const config = ceilingConfigs.find((name) => existsSync(join(dir, name)));
	if (!existsSync(join(dir, "package.json")) || config === undefined) {
		throw new UsageError(`${dir} needs a package.json and one of ${ceilingConfigs.join(", ")}.`);
	}
	return { dir, config };
};

const visibleFiles = (repo: string, roots: string[]) => {
	const listed = git(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...roots]).split(
		"\0",
	);
	return [...new Set(listed)].filter((path) => path !== "" && existsSync(join(repo, path)));
};

const rootOf = (roots: string[], path: string) => roots.find((root) => root === "." || path.startsWith(`${root}/`));

const moduleOf = (root: string, path: string) => {
	if (root === ".") return path.split("/")[0] ?? path;
	return `${root}/${path.slice(root.length + 1).split("/")[0] ?? ""}`;
};

const isTestPath = (path: string) => {
	const name = basename(path);
	if (/\.(test|spec)\.[^.]+$/.test(name) || /_test\.[^.]+$/.test(name) || /^test_.*\.py$/.test(name)) return true;
	return path
		.split("/")
		.slice(0, -1)
		.some((folder) => folder === "__tests__" || folder === "tests");
};

const countLines = (text: string) => text.split("\n").length - 1;

const readSources = (repo: string, roots: string[], files: string[]): SourceFile[] =>
	files.flatMap((path) => {
		const root = rootOf(roots, path);
		if (root === undefined || !sourceExtensions.has(posix.extname(path))) return [];
		const text = readFileSync(join(repo, path), "utf8");
		return [{ path, module: moduleOf(root, path), lines: countLines(text), isTest: isTestPath(path), text }];
	});

const hasHead = (repo: string) =>
	spawnSync("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: repo, env }).status === 0;

const subjects30d = (repo: string, args: string[]) =>
	hasHead(repo) ? git(repo, ["log", "--since=30 days ago", "--format=%s", ...args, "HEAD"]).split("\n") : [];

const recentCommits = (repo: string, paths: string[]) => {
	if (!hasHead(repo)) return 0;
	return Number(git(repo, ["rev-list", "--count", `--since=${recentWindow}`, "HEAD", "--", ...paths]).trim());
};

const measureModules = (repo: string, sources: SourceFile[]): Module[] => {
	const modules = new Map<string, Module>();
	for (const source of sources.filter((file) => !file.isTest)) {
		const module = modules.get(source.module) ?? { path: source.module, lines: 0, files: 0, commits90d: 0 };
		module.lines += source.lines;
		module.files += 1;
		modules.set(source.module, module);
	}
	for (const module of modules.values()) {
		module.commits90d = recentCommits(repo, [module.path]);
	}
	return [...modules.values()].sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
};

const parseSubpathTarget = (value: unknown): string | undefined => {
	if (typeof value === "string") return value;
	const conditions = Array.isArray(value) ? value : Object.values(isRecord(value) ? value : {});
	for (const condition of conditions) {
		const target = parseSubpathTarget(condition);
		if (target !== undefined) return target;
	}
	return undefined;
};

const parseSubpathImports = (manifest: unknown): SubpathImports => {
	const field = isRecord(manifest) ? manifest["imports"] : undefined;
	const imports: SubpathImports = new Map();
	for (const [key, value] of Object.entries(isRecord(field) ? field : {})) {
		const target = parseSubpathTarget(value);
		if (target !== undefined) imports.set(key, target);
	}
	return imports;
};

const matchSubpath = (imports: SubpathImports, specifier: string) => {
	const exact = imports.get(specifier);
	if (exact !== undefined) return exact;
	let best: { prefix: string; target: string } | undefined;
	for (const [key, target] of imports) {
		const [prefix = "", suffix, ...rest] = key.split("*");
		const isPattern = suffix !== undefined && rest.length === 0;
		const fits =
			isPattern && specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= key.length - 1;
		if (fits && (best === undefined || prefix.length > best.prefix.length)) {
			const middle = specifier.slice(prefix.length, specifier.length - suffix.length);
			best = { prefix, target: target.replaceAll("*", middle) };
		}
	}
	return best?.target;
};

const readSubpathImports = (repo: string, dir: string) => {
	const path = join(repo, dir, "package.json");
	try {
		return parseSubpathImports(JSON.parse(readFileSync(path, "utf8")));
	} catch (error) {
		throw new Error(`cannot read the imports field of ${path}`, { cause: error });
	}
};

const packageScope = (repo: string, importer: string) => {
	for (let dir = posix.dirname(importer); ; dir = posix.dirname(dir)) {
		if (existsSync(join(repo, dir, "package.json"))) return dir;
		if (dir === ".") return undefined;
	}
};

const specifierBase = (repo: string, importer: string, specifier: string) => {
	if (specifier === "." || specifier === ".." || specifier.startsWith("./") || specifier.startsWith("../")) {
		return posix.join(posix.dirname(importer), specifier);
	}
	if (!specifier.startsWith("#")) return undefined;
	const scope = packageScope(repo, importer);
	if (scope === undefined) return undefined;
	const target = matchSubpath(readSubpathImports(repo, scope), specifier);
	return target === undefined ? undefined : posix.join(scope, target);
};

const resolveFile = (files: Map<string, SourceFile>, base: string) => {
	const extension = posix.extname(base);
	const twins = (typescriptTwins.get(extension) ?? []).map((twin) => base.slice(0, -extension.length) + twin);
	const candidates = [...resolutionSuffixes.map((suffix) => base + suffix), ...twins];
	return candidates.map((candidate) => files.get(candidate)).find((file) => file !== undefined);
};

const scanImports = (source: SourceFile, loader: JavaScriptLoader) => {
	try {
		return new Bun.Transpiler({ loader }).scanImports(source.text);
	} catch (error) {
		throw new Error(`cannot scan the imports of ${source.path}`, { cause: error });
	}
};

const isPython = (source: SourceFile) => posix.extname(source.path) === ".py";

const isPythonImport = (value: unknown): value is PythonImport =>
	isRecord(value) &&
	typeof value["module"] === "string" &&
	typeof value["level"] === "number" &&
	Array.isArray(value["names"]) &&
	value["names"].every((name) => typeof name === "string");

const parsePythonFacts = (path: string, value: unknown): PythonFacts => {
	const { imports, proseLines, error } = isRecord(value) ? value : {};
	if (typeof error === "string") throw new Error(`cannot parse the Python in ${path}: ${error}`);
	if (!Array.isArray(imports) || !imports.every(isPythonImport) || typeof proseLines !== "number") {
		throw new Error(`python-facts.py printed no facts for ${path}`);
	}
	return { imports, proseLines };
};

const readPythonFacts = (repo: string, sources: SourceFile[]) => {
	const paths = sources.filter((source) => isPython(source) && !source.isTest).map((source) => source.path);
	if (paths.length === 0) return new Map<string, PythonFacts>();
	const run = spawnSync("python3", [pythonFactsScript], {
		cwd: repo,
		env,
		input: JSON.stringify(paths),
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
	if (run.error !== undefined) throw new Error("measure.ts needs python3 to read Python files", { cause: run.error });
	if (run.status !== 0) throw new Error(`python-facts.py exited ${String(run.status)}: ${run.stderr}`);
	const printed: unknown = JSON.parse(run.stdout);
	return new Map(
		Object.entries(isRecord(printed) ? printed : {}).map(([path, value]) => [path, parsePythonFacts(path, value)]),
	);
};

const pythonName = (repo: string, path: string) => {
	const name = basename(path) === "__init__.py" ? [] : [basename(path, ".py")];
	let dir = posix.dirname(path);
	while (dir !== "." && existsSync(join(repo, dir, "__init__.py"))) {
		name.unshift(basename(dir));
		dir = posix.dirname(dir);
	}
	return name;
};

const pythonBase = (repo: string, importer: string, entry: PythonImport) => {
	if (entry.level === 0) return entry.module.split(".");
	const name = pythonName(repo, importer);
	const pkg = basename(importer) === "__init__.py" ? name : name.slice(0, -1);
	if (entry.level - 1 > pkg.length) return undefined;
	return [...pkg.slice(0, pkg.length - entry.level + 1), ...(entry.module === "" ? [] : entry.module.split("."))];
};

const findPython = (byName: Map<string, SourceFile>, candidates: string[][]) =>
	candidates.map((parts) => byName.get(parts.join("."))).find((file) => file !== undefined);

const pythonTargets = (context: ImportContext, importer: SourceFile, entry: PythonImport) => {
	const base = pythonBase(context.repo, importer.path, entry);
	if (base === undefined) return [];
	const prefixes = base.map((_, cut) => base.slice(0, base.length - cut));
	const candidates = entry.names.length === 0 ? [prefixes] : entry.names.map((name) => [[...base, name], base]);
	const files = candidates.map((names) => findPython(context.byName, names)).filter((file) => file !== undefined);
	return files.filter((file, index) => files.findIndex((other) => other.module === file.module) === index);
};

const importTargets = (context: ImportContext, importer: SourceFile): SourceFile[] => {
	const loader = scriptLoaders.get(posix.extname(importer.path));
	if (loader === undefined) {
		const imports = context.python.get(importer.path)?.imports ?? [];
		return imports.flatMap((entry) => pythonTargets(context, importer, entry));
	}
	return scanImports(importer, loader).flatMap(({ path: specifier }) => {
		const base = specifierBase(context.repo, importer.path, specifier);
		const target = base === undefined ? undefined : resolveFile(context.byPath, base);
		return target === undefined ? [] : [target];
	});
};

const measureImportEdges = (repo: string, sources: SourceFile[], python: Map<string, PythonFacts>) => {
	const importers = sources.filter((source) => scriptLoaders.has(posix.extname(source.path)) || isPython(source));
	if (importers.length === 0) return null;

	const context: ImportContext = {
		repo,
		byPath: new Map(sources.map((source) => [source.path, source])),
		byName: new Map(sources.filter(isPython).map((source) => [pythonName(repo, source.path).join("."), source])),
		python,
	};
	const edges = new Map<string, ImportEdge>();
	for (const importer of importers.filter((source) => !source.isTest)) {
		for (const target of importTargets(context, importer)) {
			if (target.module === importer.module) continue;
			const key = `${importer.module}\0${target.module}`;
			const edge = edges.get(key) ?? { from: importer.module, to: target.module, imports: 0 };
			edge.imports += 1;
			edges.set(key, edge);
		}
	}
	return [...edges.values()].sort(
		(a, b) => b.imports - a.imports || a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
	);
};

const reachable = (next: Map<string, string[]>, start: string) => {
	const seen = new Set<string>();
	const todo = [...(next.get(start) ?? [])];
	for (let node = todo.pop(); node !== undefined; node = todo.pop()) {
		if (seen.has(node)) continue;
		seen.add(node);
		todo.push(...(next.get(node) ?? []));
	}
	return seen;
};

const importCycles = (edges: ImportEdge[]) => {
	const next = new Map<string, string[]>();
	for (const edge of edges) next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
	const reach = new Map([...next.keys()].map((node) => [node, reachable(next, node)]));
	const cycles = new Map<string, string[]>();
	for (const [node, reached] of reach) {
		const cycle = [...reached].filter((other) => reach.get(other)?.has(node) === true).sort();
		if (cycle.length >= 2) cycles.set(cycle.join("\0"), cycle);
	}
	return [...cycles.values()].sort((a, b) => b.length - a.length || (a[0] ?? "").localeCompare(b[0] ?? ""));
};

const commentOnlyLines = (text: string, comment: RegExp) => {
	const commented = new Set<number>();
	let line = 0;
	let scanned = 0;
	const code = text.replace(comment, (match: string, offset: number) => {
		line += countLines(text.slice(scanned, offset));
		scanned = offset;
		for (let covered = line; covered <= line + countLines(match); covered += 1) commented.add(covered);
		return match.replaceAll(/[^\n]/g, "");
	});
	return code.split("\n").filter((rest, index) => commented.has(index) && rest.trim() === "").length;
};

const proseLinesOf = (source: SourceFile, python: Map<string, PythonFacts>) => {
	const extension = posix.extname(source.path);
	if (extension === ".py") return python.get(source.path)?.proseLines ?? 0;
	return commentOnlyLines(source.text, extension === ".rb" ? hashComment : slashComment);
};

const sumLines = (sources: SourceFile[]) => sources.reduce((total, source) => total + source.lines, 0);

const share = (part: number, whole: number, digits: number) =>
	whole === 0 ? null : Math.round((part / whole) * 10 ** digits) / 10 ** digits;

const measureCopyLoad = (sources: SourceFile[], python: Map<string, PythonFacts>, sourceLines: number) => {
	const testLines = sumLines(sources.filter((source) => source.isTest));
	const production = sources.filter((source) => !source.isTest);
	const proseLines = production.reduce((total, source) => total + proseLinesOf(source, python), 0);
	return {
		testLines,
		testLinesPerSourceLine: share(testLines, sourceLines, 2),
		proseLines,
		proseShare: share(proseLines, sourceLines, 3),
	};
};

const foldersOverCap = (roots: string[], files: string[]) => {
	const entries = new Map<string, Set<string>>();
	for (const file of files) {
		const root = rootOf(roots, file);
		if (root === undefined) continue;
		for (let child = file; child !== root; child = posix.dirname(child)) {
			const parent = posix.dirname(child);
			entries.set(parent, (entries.get(parent) ?? new Set()).add(child));
		}
	}
	return [...entries]
		.map(([path, children]) => ({ path, entries: children.size }))
		.filter((folder) => folder.entries > folderCap)
		.sort((a, b) => b.entries - a.entries || a.path.localeCompare(b.path));
};

const filesOverCap = (repo: string, files: string[]) => {
	const large = files
		.map((path) => ({ path, tokens: Math.ceil(statSync(join(repo, path)).size / bytesPerToken) }))
		.filter(({ path, tokens }) => tokens > fileCap && !lockfile.test(basename(path)));
	if (large.length === 0) return [];
	const paths = large.map(({ path }) => path);
	const text = new Set(git(repo, ["grep", "--untracked", "-I", "-lz", "-e", "", "--", ...paths]).split("\0"));
	const generated = git(repo, ["check-attr", "-z", "linguist-generated", "--", ...paths]).split("\0");
	return large
		.filter(({ path }, index) => text.has(path) && !["set", "true"].includes(generated[index * 3 + 2] ?? ""))
		.sort((a, b) => b.tokens - a.tokens || a.path.localeCompare(b.path));
};

const parseLintReport = (stdout: string): unknown => {
	try {
		return JSON.parse(stdout);
	} catch (error) {
		throw new Error(`oxlint printed no JSON report: ${stdout.slice(0, 500)}`, { cause: error });
	}
};

const parseRuleCounts = (stdout: string): RuleCounts => {
	const report = parseLintReport(stdout);
	const diagnostics = isRecord(report) ? report["diagnostics"] : undefined;
	if (!Array.isArray(diagnostics)) throw new Error(`oxlint printed no diagnostics list: ${stdout.slice(0, 200)}`);
	const counts: RuleCounts = new Map();
	for (const diagnostic of diagnostics) {
		const code = isRecord(diagnostic) ? diagnostic["code"] : undefined;
		const rule = typeof code === "string" ? code : "(no code)";
		counts.set(rule, (counts.get(rule) ?? 0) + 1);
	}
	return counts;
};

const lintOnce = (options: Options, scratch: string, config: string) => {
	const bin = join(scratch, "node_modules", ".bin");
	const typeAwareLinter = typeAwareLinters.map((name) => join(bin, name)).find((path) => existsSync(path));
	const run = spawnSync(join(bin, "oxlint"), ["-c", join(scratch, config), "--format=json", ...options.roots], {
		cwd: options.repo,
		env: typeAwareLinter === undefined ? env : { ...env, OXLINT_TSGOLINT_PATH: typeAwareLinter },
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
	if (run.status !== 0 && run.status !== 1) throw new Error(`oxlint exited ${String(run.status)}: ${run.stderr}`);
	return parseRuleCounts(run.stdout);
};

const compareRuns = (first: RuleCounts, second: RuleCounts) => {
	const ruleCounts: Record<string, number> = {};
	const unstableRules: UnstableRule[] = [];
	const rules = [...new Set([...first.keys(), ...second.keys()])];
	const ranked = rules.sort((a, b) => (first.get(b) ?? 0) - (first.get(a) ?? 0) || a.localeCompare(b));
	for (const rule of ranked) {
		const counts: [number, number] = [first.get(rule) ?? 0, second.get(rule) ?? 0];
		if (counts[0] === counts[1]) ruleCounts[rule] = counts[0];
		else unstableRules.push({ rule, counts });
	}
	return { ruleCounts, unstableRules };
};

const measureCeiling = (options: Options, ceiling: Ceiling) => {
	const scratch = mkdtempSync(join(tmpdir(), "dunstify-ceiling-"));
	try {
		cpSync(ceiling.dir, scratch, { recursive: true, filter: (path) => basename(path) !== "node_modules" });
		const install = spawnSync(process.execPath, ["install"], { cwd: scratch, env, stdio: ["ignore", 2, 2] });
		if (install.status !== 0) throw new Error(`bun install failed in a copy of ${ceiling.dir}`);
		return compareRuns(lintOnce(options, scratch, ceiling.config), lintOnce(options, scratch, ceiling.config));
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
};

const exitCodeOf = (run: SpawnSyncReturns<Buffer>, command: string) => {
	if (run.status !== null) return run.status;
	if (run.signal !== null) return 128 + constants.signals[run.signal];
	throw new Error(`sh -c ${command} did not start`, { cause: run.error });
};

const runCommand = (repo: string, command: string): Run => {
	const start = performance.now();
	const run = spawnSync("sh", ["-c", command], { cwd: repo, env, stdio: ["ignore", 2, 2] });
	const seconds = Math.round((performance.now() - start) / 10) / 100;
	return { command, exitCode: exitCodeOf(run, command), seconds };
};

const measure = (options: Options) => {
	const files = visibleFiles(options.repo, options.roots);
	const sources = readSources(options.repo, options.roots, files);
	const ceiling =
		options.ceiling === undefined
			? { ruleCounts: null, unstableRules: [] }
			: measureCeiling(options, options.ceiling);
	const python = readPythonFacts(options.repo, sources);
	const importEdges = measureImportEdges(options.repo, sources, python);
	const sourceLines = sumLines(sources.filter((source) => !source.isTest));
	return {
		roots: options.roots,
		sourceLines,
		modules: measureModules(options.repo, sources),
		importEdges,
		importCycles: importEdges === null ? null : importCycles(importEdges),
		copyLoad: {
			...measureCopyLoad(sources, python, sourceLines),
			mergedPrs30d: subjects30d(options.repo, ["--first-parent"]).filter((line) => prSubject.test(line)).length,
			reverts30d: subjects30d(options.repo, []).filter((line) => revertSubject.test(line)).length,
		},
		commits90d: recentCommits(options.repo, options.roots),
		filesOver5000Tokens: filesOverCap(options.repo, files),
		foldersOver20: foldersOverCap(options.roots, files),
		...ceiling,
		runs: options.commands.map((command) => runCommand(options.repo, command)),
	};
};

const main = () => {
	let options: Options;
	try {
		options = parseOptions(process.argv.slice(2));
	} catch (error) {
		if (!(error instanceof UsageError)) throw error;
		process.stderr.write(`${error.message} ${usage}\n`);
		process.exit(2);
	}
	process.stdout.write(`${JSON.stringify(measure(options), null, 2)}\n`);
};

main();
