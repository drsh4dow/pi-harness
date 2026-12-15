import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import process, { env } from "node:process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { parseJson } from "nx/src/utils/json.js";
import { stat } from "node:fs/promises";
import { text } from "node:stream/consumers";

type Named<Value> = Readonly<Record<string, Value>>;

type Names = ReadonlyArray<string>;

type Input = Named<boolean | Names | string>;

interface Target {
	readonly after?: Names;
	readonly cache?: { readonly inputs: ReadonlyArray<Input>; readonly outputs: Names };
	readonly command?: string;
	readonly script?: string;
}

interface Project {
	readonly dependencies?: Names;
	readonly separate?: Names;
	readonly root: string;
	readonly targets: Named<Target>;
}

interface Contract {
	readonly manifests: ReadonlyArray<string>;
	readonly name: string;
	readonly projects: Named<Project>;
}

interface ResolvedTarget {
	readonly cache?: boolean;
	readonly configurations?: unknown;
	readonly continuous?: boolean;
	readonly dependsOn?: unknown;
	readonly executor: string;
	readonly inputs?: unknown;
	readonly metadata?: { readonly scriptContent?: string };
	readonly options: unknown;
	readonly outputs?: unknown;
}

interface ResolvedProject {
	readonly root: string;
	readonly targets: Named<ResolvedTarget>;
}

interface Graph {
	readonly dependencies: Named<ReadonlyArray<{ readonly target: string }>>;
	readonly nodes: Named<{ readonly data: ResolvedProject }>;
}

interface Inventory {
	readonly files: ReadonlyArray<string>;
	readonly graph: Graph;
}

const manifest = /(?:^|\/)(?:package\.json|Cargo\.toml|pyproject\.toml|project\.json|nx\.json)$/u;
const none = 0;

const compare = (actual: Names, expected: Names, label: string): void => {
	deepStrictEqual(actual.toSorted(), expected.toSorted(), label);
};

const kinds = ["fileset", "env", "runtime", "externalDependencies", "workingDirectory", "json"];

const directInput = (item: Input | null): boolean =>
	item !== null &&
	!Object.hasOwn(item, "input") &&
	!Object.hasOwn(item, "dependentTasksOutputFiles") &&
	kinds.some((key) => Object.hasOwn(item, key));

const verifyCache = (
	{ id, tag }: { readonly id: string; readonly tag: string },
	{ cache, command = "", script = "" }: Target,
	target: ResolvedTarget,
): void => {
	if (cache) {
		ok(id !== "gates" && id !== "check" && (script || command), `${tag}: must run uncached`);
		ok(Array.isArray(cache.inputs) && cache.inputs.length > none, `${tag}: missing cache inputs`);
		ok(cache.inputs.every(directInput), `${tag}: direct input objects required`);
		ok(Array.isArray(cache.outputs), `${tag}: missing cache outputs`);
		equal(target.cache, true, `${tag}: expected caching`);
		deepStrictEqual(target.inputs, cache.inputs, `${tag}: cache inputs`);
		deepStrictEqual(target.outputs, cache.outputs, `${tag}: cache outputs`);
	} else {
		equal(target.cache ?? false, false, `${tag}: must run uncached`);
	}
};

const verify = ({ files, graph }: Inventory, { manifests, projects }: Contract): void => {
	compare(
		files.filter((file) => manifest.test(file)),
		manifests,
		"Unexpected or missing manifest. Account for each project, fixture and nested workspace.",
	);
	compare(Object.keys(graph.nodes), Object.keys(projects), "Nx project coverage");

	for (const [name, expected] of Object.entries(projects)) {
		const { root, targets, dependencies = [], separate = [] } = expected;
		const project = graph.nodes[name];
		const edges = graph.dependencies[name];

		ok(project && edges, `${name}: missing project or dependencies`);
		equal(project.data.root, root, `${name}: wrong project root`);
		compare(
			edges.map((edge) => edge.target),
			dependencies,
			`${name}: dependencies`,
		);

		for (const [id, spec] of Object.entries(targets)) {
			const { after = [], command = "", script = "" } = spec;
			const tag = `${name}:${id}`;
			const target: ResolvedTarget | undefined = project.data.targets[id];

			ok(target, `${tag} is missing`);

			for (const dependency of after) {
				ok(Object.hasOwn(targets, dependency), `${tag}: unknown prerequisite ${dependency}`);
			}

			deepStrictEqual(target.dependsOn ?? [], after, `${tag}: prerequisites`);
			verifyCache({ id, tag }, spec, target);
			equal(target.continuous ?? false, false, `${tag}: must finish before dependents run`);
			deepStrictEqual(target.configurations ?? {}, {}, `${tag}: unexpected overrides`);

			if (script !== "") {
				equal(target.executor, "nx:run-script", tag);
				deepStrictEqual(target.options, { script: id }, tag);
				ok(target.metadata, `${tag}: missing script metadata`);
				equal(target.metadata.scriptContent, script, `${tag}: native command`);
			} else if (command === "") {
				equal(target.executor, "nx:noop", tag);
				deepStrictEqual(target.options, {}, `${tag}: command`);
			} else {
				equal(target.executor, "nx:run-commands", tag);
				deepStrictEqual(target.options, { command }, `${tag}: command`);
			}
		}

		const reachable = new Set(["check"]);

		for (const id of reachable) {
			const required = targets[id];

			ok(required, `${name}: missing ${id}`);

			for (const dependency of required.after ?? []) {
				reachable.add(dependency);
			}
		}

		ok(reachable.has("gates"), `${name}: check must depend on gates`);
		compare([...reachable, ...separate], Object.keys(targets), `${name}: check coverage`);
	}
};

const maxBuffer = 16_777_216;
const firstArgument = 2;
const failure = 1;
const success = 0;
const one = 1;

const environment = Object.fromEntries([
	...Object.entries(env),
	["FORCE_COLOR", "0"],
	["NX_DAEMON", "false"],
	["NX_INTERACTIVE", "false"],
	["NX_NO_CLOUD", "true"],
]);

const output = async (command: string, args: ReadonlyArray<string>): Promise<string> => {
	const child = execFile(command, args, { env: environment, maxBuffer });

	const { stdout, stderr } = child;

	ok(stdout && stderr);

	const [result, error] = await Promise.all([text(stdout), text(stderr), once(child, "close")]);

	equal(child.exitCode, success, `${command} ${args.join(" ")} failed: ${error}`);

	return result;
};

const gitFiles = async (): Promise<Names> => {
	const paths = await output("git", ["ls-files", "-coz", "--exclude-standard"]);

	return paths.split("\0");
};

const select = ({ name, projects }: Contract, task: string): Names => {
	if (Object.keys(projects).length > one && (task === "check" || task === "gates")) {
		return ["run-many", "-t", task];
	}

	return ["run", `${name}:${task}`];
};

const workspace = async (contract: Contract, inventory?: Names): Promise<void> => {
	const args = process.argv.slice(firstArgument);
	const [task = ""] = args;
	const { name, projects } = contract;
	const project = projects[name];

	ok(project, `Unknown project: ${name}`);
	ok(
		args.length === none || (args.length === one && Object.hasOwn(project.targets, task)),
		"Unknown workspace target",
	);

	const nx = createRequire(import.meta.url).resolve("nx");

	const paths = inventory ?? (await gitFiles());
	const tracked = paths.filter((file) => manifest.test(file));

	const entries = await Promise.all(
		tracked.map(async (file) => {
			const entry = await stat(file, { throwIfNoEntry: false });

			return Boolean(entry);
		}),
	);

	const files = tracked.filter((_file, index) => entries[index] ?? false);

	const stdout = await output(process.execPath, [nx, "graph", "--print"]);

	const { graph } = parseJson<{ graph: Graph }>(stdout);

	verify({ files, graph }, contract);

	if (args.length === one) {
		const argsForNx = [nx, ...select(contract, task), "--outputStyle=static"];

		const child = spawn(process.execPath, argsForNx, {
			env: environment,
			stdio: "inherit",
		});

		await once(child, "close");
		process.exitCode = child.exitCode ?? failure;
	}
};

export { verify, workspace };
