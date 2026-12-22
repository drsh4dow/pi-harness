import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import process, { env } from "node:process";
import { readFile, stat } from "node:fs/promises";
import { once } from "node:events";
import { text } from "node:stream/consumers";

import { z } from "zod";

type Names = ReadonlyArray<string>;

type Named<Value> = Readonly<Record<string, Value>>;

interface Task {
	readonly phase: "gate" | "test" | "separate" | "edit";
	readonly when?: "raw" | "baseline";
	readonly command: string;
	readonly after?: Names;
	readonly cache?: { readonly inputs: Names; readonly outputs: Names; readonly env: Names };
	readonly roots?: Names;
}

interface Project {
	readonly root: string;
	readonly dependencies?: Names;
	readonly tasks: Named<Task>;
}

interface Contract {
	readonly manifests: Names;
	readonly projects: Named<Project>;
	readonly tools: Names;
	readonly prepare: string;
	readonly language: string;
	readonly required: Names;
	readonly coverage: ReadonlyArray<{
		readonly source: string;
		readonly test: (path: string) => boolean;
	}>;
}

const names = z.array(z.string());
const dependency = z.object({ name: z.string() });
const edges = z.object({ items: z.array(dependency) });
const packageRow = z.object({ directDependencies: edges, name: z.string(), path: z.string() });
const packagesSchema = z.object({ items: z.array(packageRow) });
const graph = z.object({ data: z.object({ packages: packagesSchema }) });

const definition = z.object({
	cache: z.boolean(),
	env: names,
	inputs: names,
	interactive: z.literal(false),
	outputs: names,
	passThroughEnv: z.null(),
	persistent: z.literal(false),
});

const planned = z.object({
	command: z.string(),
	dependencies: names,
	inputs: z.record(z.string(), z.string()),
	resolvedTaskDefinition: definition,
	taskId: z.string(),
	with: z.tuple([]),
});

const dryPlan = z.object({
	envMode: z.literal("strict"),
	monorepo: z.boolean(),
	tasks: z.array(planned),
});

const declaredTask = z.object({ cache: z.boolean(), inputs: names.optional() });

const settings = z.object({
	cacheDir: z.never().optional(),
	globalPassThroughEnv: names,
	tasks: z.record(z.string(), declaredTask),
});

const manifest = /(?:^|\/)(?:package\.json|Cargo\.toml|pyproject\.toml|project\.json|turbo\.jsonc?)$/u;

const success = 0;
const failure = 1;
const firstArgument = 2;
const maxBuffer = 67_108_864;
const commandLine = process.argv.slice(firstArgument);

const passThrough = [
	"TMPDIR",
	"MISE_AUTO_INSTALL",
	"MISE_OFFLINE",
	"RUSTUP_AUTO_INSTALL",
	"RUSTUP_TOOLCHAIN",
	"CARGO_TARGET_DIR",
	"CARGO_NET_OFFLINE",
	"CARGO_BUILD_JOBS",
	"UV_NO_SYNC",
	"UV_PYTHON",
	"UV_OFFLINE",
	"UV_PYTHON_DOWNLOADS",
	"UV_PROJECT_ENVIRONMENT",
	"RAYON_NUM_THREADS",
	"GOMAXPROCS",
	"DUNST_ROOT",
	"RUSTC_WRAPPER",
	"SCCACHE_DIR",
];

const compare = (actual: Names, expected: Names, label: string): void => {
	deepStrictEqual(actual.toSorted(), expected.toSorted(), label);
};

const output = async (command: string, args: Names, environment: Named<string | undefined> = env): Promise<string> => {
	const child = execFile(command, args, { env: environment, maxBuffer });
	const { stdout, stderr } = child;
	ok(stdout && stderr);
	const [result, error] = await Promise.all([text(stdout), text(stderr), once(child, "close")]);
	equal(child.exitCode, success, `${command} ${args.join(" ")} failed: ${error}`);

	return result;
};

const reviewed = (projects: Named<Project>): Map<string, Task> => {
	const tasks = new Map<string, Task>();

	for (const [name, project] of Object.entries(projects)) {
		const gates = new Set<string>();

		for (const [key, task] of Object.entries(project.tasks)) {
			if (task.phase === "gate") {
				gates.add(`${name}#${key}`);
			}
		}

		ok(gates.size > success, `${name}: no gates`);
		ok(
			Object.values(project.tasks).some((task) => task.phase === "test") ||
				(name === "//" && Object.keys(projects).length > failure),
			`${name}: no test suite`,
		);

		for (const [key, task] of Object.entries(project.tasks)) {
			const id = `${name}#${key}`;
			ok(
				!["dev", "gates", "check", "check:cold", "verify-workspace"].includes(key) &&
					task.command.trim() &&
					task.command !== "<NONEXISTENT>",
				`${id}: native command required`,
			);

			if (task.phase !== "gate") {
				for (const gate of gates) {
					ok((task.after ?? []).includes(gate), `${id}: missing prerequisite ${gate}`);
				}
			}

			if (task.cache) {
				ok(
					["typecheck", "format"].includes(key) && task.phase === "gate" && name === "//",
					`${id}: must run uncached`,
				);
				ok(
					task.cache.inputs.includes("$TURBO_DEFAULT$") && task.cache.env.includes("DUNST_TOOLCHAIN"),
					`${id}: incomplete inputs`,
				);
			}

			tasks.set(id, task);
		}
	}

	for (const [id, task] of tasks) {
		for (const prerequisite of task.after ?? []) {
			const required = tasks.get(prerequisite);
			ok(required && required.phase === "gate", `${id}: unknown gate prerequisite ${prerequisite}`);
		}
	}

	return tasks;
};

const verify = (tasks: Named<Task>, raw: string, sources: Names): void => {
	const plan = dryPlan.parse(JSON.parse(raw));

	const qualify = (name: string): string => {
		if (plan.monorepo) {
			return name;
		}

		return `//#${name}`;
	};

	compare(
		plan.tasks.map(({ taskId }: { readonly taskId: string }) => qualify(taskId)),
		Object.keys(tasks),
		"Turbo task coverage",
	);

	for (const row of plan.tasks) {
		const id = qualify(row.taskId);
		const spec = tasks[id];
		ok(spec, `${id}: unknown task`);
		equal(row.command, spec.command, `${id}: native command`);
		compare(row.dependencies.map(qualify), spec.after ?? [], `${id}: prerequisites`);
		deepStrictEqual(row.with, [], `${id}: unexpected sidecars`);
		const def = row.resolvedTaskDefinition;
		equal(def.cache, Boolean(spec.cache), `${id}: cache policy`);
		const { inputs, outputs, env: keys } = spec.cache ?? { env: [], inputs: [], outputs: [] };
		compare(
			def.inputs,
			inputs.filter((input) => input !== "$TURBO_DEFAULT$"),
			`${id}: cache inputs`,
		);
		compare(def.outputs, outputs, `${id}: outputs`);
		compare(def.env, keys, `${id}: cache environment`);

		if (spec.cache) {
			ok(sources.length > success, `${id}: empty input set`);

			for (const path of sources) {
				ok(Object.hasOwn(row.inputs, path), `${id}: untracked cache input ${path}`);
			}
		}
	}
};

const changed = async (): Promise<Names> => {
	const result = await output("git", ["merge-base", "HEAD", env["DUNST_BASE"] ?? "main"]).catch(() => "");

	if (!result) {
		return [];
	}

	const edits = await output("git", ["diff", "--no-renames", "--name-only", "-z", result.trim(), "--"]);

	const added = await output("git", ["ls-files", "--others", "--exclude-standard", "-z"]);

	return (edits + added).split("\0").filter(Boolean);
};

const affected = (projects: Named<Project>, tasks: Named<Task>, changes: Names): Set<string> => {
	const full = new Set(Object.keys(tasks));
	const selected = new Set<string>();
	const packages = new Set<string>();

	for (const path of changes) {
		if (!/\.(?:tsx?|[cm]?js|py|rs)$/u.test(path) || /(?:^|\/)tools\/|\.config\./u.test(path)) {
			return full;
		}

		const owners = Object.keys(projects).filter((name) => {
			const project = projects[name];

			return project !== globalThis.undefined && name !== "//" && path.startsWith(`${project.root}/`);
		});

		if (owners.length > failure) {
			return full;
		}

		const [owner] = owners;

		if (owner === globalThis.undefined) {
			const tests = Object.keys(tasks).filter((id) => {
				const test = tasks[id];

				return test !== globalThis.undefined && (test.roots ?? []).some((root) => path.startsWith(`${root}/`));
			});

			if (tests.length === success) {
				return full;
			}

			for (const id of tests) {
				selected.add(id);
			}
		} else {
			packages.add(owner);
		}
	}

	for (const name of packages) {
		for (const [other, project] of Object.entries(projects)) {
			if ((project.dependencies ?? []).includes(name)) {
				packages.add(other);
			}
		}
	}

	if (packages.size + selected.size === success) {
		return full;
	}

	for (const [id, task] of Object.entries(tasks)) {
		const [name] = id.split("#");

		if (
			name !== globalThis.undefined &&
			(packages.has(name) || (name === "//" && (task.phase === "gate" || (packages.size > success && !task.roots))))
		) {
			selected.add(id);
		}
	}

	return selected;
};

const visibleFiles = async (): Promise<Names> => {
	const raw = await output("git", ["ls-files", "-coz", "--exclude-standard"]);

	return raw.split("\0").filter(Boolean);
};

const preflight = async (contract: Contract, paths: Names): Promise<void> => {
	const visible = new Set<string>();
	await Promise.all(
		paths.map(async (path) => {
			const entry = await stat(path, { throwIfNoEntry: false });

			if (entry && entry.isFile() && (manifest.test(path) || entry.size > success)) {
				visible.add(path);
			}
		}),
	);
	const files = [...visible];
	compare(
		paths.filter((path) => manifest.test(path) && visible.has(path)),
		contract.manifests,
		"Unexpected or missing manifest. Account for each project, fixture and nested workspace.",
	);

	for (const path of contract.required) {
		ok(visible.has(path), `Missing or empty gate fixture or entry: ${path}`);
	}

	for (const pattern of contract.coverage) {
		ok(
			files.some((path) => pattern.test(path)),
			`Empty source or test suite: ${pattern.source}`,
		);
	}

	const config = settings.parse(JSON.parse(await readFile("turbo.json", "utf8")));
	const allowed = [...passThrough];

	if (contract.language === "root") {
		allowed.push("BUN_INSTALL_CACHE_DIR", "UV_CACHE_DIR");
	}

	equal(env["TURBO_CACHE_DIR"], globalThis.undefined, "Leave cacheDir unset for linked worktrees");
	deepStrictEqual(config.globalPassThroughEnv, allowed, "Unexpected workspace environment");
	const root = contract.projects["//"];
	ok(root, "Missing root project");

	for (const [key, spec] of Object.entries(root.tasks)) {
		if (spec.cache) {
			const declared = config.tasks[key];
			ok(declared);
			deepStrictEqual(declared.inputs, spec.cache.inputs, `${key}: cache inputs`);
		}
	}
};

const optionsFor = (mode: string): Names => {
	if (mode === "check:cold") {
		return ["--concurrency=2", "--cache=local:,remote:"];
	}

	return ["--concurrency=2", "--cache=local:rw,remote:"];
};

const includeSuite = (mode: string, task: Task, partial: boolean): boolean => {
	if (mode === "gates") {
		return false;
	}

	if (mode === "test:kits") {
		return task.phase === "separate";
	}

	return task.phase === "test" || (partial && task.phase === "edit");
};

const workspace = async (contract: Contract, inventory?: Names): Promise<void> => {
	const [mode = "verify-workspace"] = commandLine;
	ok(
		commandLine.length <= failure &&
			["gates", "dev", "check", "check:cold", "verify-workspace", "test:kits"].includes(mode),
		"Unknown workspace target",
	);
	const { projects, prepare } = contract;
	const tasks = reviewed(projects);
	await preflight(contract, inventory ?? (await visibleFiles()));

	const prepared = await output("sh", ["-ec", `sh "${prepare}" --check; . ./.dunst/env.sh; env -0`]);

	const environment = Object.fromEntries(
		prepared
			.split("\0")
			.filter((field) => field !== "" && !field.startsWith("TURBO_"))
			.map((field) => {
				const split = field.indexOf("=");

				return [field.slice(success, split), field.slice(split + failure)];
			}),
	);

	ok(environment["DUNST_ROOT"] !== process.cwd(), "Recursive workspace invocation");
	environment["DUNST_ROOT"] = process.cwd();
	environment["TURBO_TELEMETRY_DISABLED"] = "1";
	environment["RAYON_NUM_THREADS"] = "2";
	environment["GOMAXPROCS"] = "2";
	environment["CARGO_BUILD_JOBS"] = "2";

	const versions = await Promise.all(
		["node", "bun", ...contract.tools].map(async (tool) => {
			const version = await output(tool, ["--version"], environment);

			return version.trim();
		}),
	);

	environment["DUNST_TOOLCHAIN"] = [process.platform, process.arch, ...versions].join(":");

	const discovered = await output(
		"sh",
		[prepare.replace("prepare.sh", "discovery.sh"), contract.language],
		environment,
	);

	const turbo = "node_modules/.bin/turbo";

	const query = graph.parse(
		JSON.parse(
			await output(
				turbo,
				["query", "{packages {items {name path directDependencies {items {name}}}}}"],
				environment,
			),
		),
	);

	const packages = query.data.packages.items;
	compare(
		packages.map(({ name }: { readonly name: string }) => name),
		Object.keys(projects),
		"Turbo project coverage",
	);

	for (const row of packages) {
		const project = projects[row.name];
		ok(project, `Unknown package: ${row.name}`);
		equal(row.path || ".", project.root, `${row.name}: package root`);
		compare(
			row.directDependencies.items.map((item) => item.name).filter((name) => name !== "//"),
			project.dependencies ?? [],
			`${row.name}: dependencies`,
		);
	}

	const options = optionsFor(mode);

	const dry = await output(turbo, ["run", ...tasks.keys(), ...options, "--dry=json"], environment);
	verify(Object.fromEntries(tasks), dry, names.parse(JSON.parse(discovered)));

	if (mode === "verify-workspace") {
		return;
	}

	let scope = new Set(tasks.keys());

	if (mode === "dev") {
		scope = affected(projects, Object.fromEntries(tasks), await changed());
	}

	const budget = await stat("budget.txt", { throwIfNoEntry: false });
	const gates: Array<string> = [];
	const suites: Array<string> = [];

	for (const [id, task] of tasks) {
		if (scope.has(id) && task.phase === "gate") {
			if (!task.when || (task.when === "baseline") === Boolean(budget)) {
				gates.push(id);
			}
		} else if (includeSuite(mode, task, scope.size < tasks.size) && scope.has(id)) {
			suites.push(id);
		}
	}

	ok(gates.length > success && (mode === "gates" || suites.length > success), `${mode} selected no work`);
	process.stdout.write(`${mode}: ${[...gates, ...suites].join(" ")}\n`);

	const execute = async (ids: Names): Promise<number> => {
		const args = ["run", ...ids, ...options, "--log-order=stream", "--log-prefix=task"];
		const child = spawn(turbo, args, { env: environment, stdio: "inherit" });
		await once(child, "close");

		return child.exitCode ?? failure;
	};

	const status = await execute(gates);

	if (status !== success || suites.length === success) {
		process.exitCode = status;

		return;
	}

	process.exitCode = await execute([...suites, "--only"]);
};

export { verify, workspace };
