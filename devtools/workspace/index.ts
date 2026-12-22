import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import nxPackage from "nx/package.json" with { type: "json" };

import { UsageError, runMain, stopped } from "#devtools/harness/index.ts";
import { stdoutOf } from "#src/client/child-process/index.ts";
import { git } from "#src/client/git/index.ts";
import { closedInputs } from "./closure.ts";
import { manifests, project, scripts, targets } from "./contract.ts";

const manifest = /(?:^|\/)(?:package\.json|Cargo\.toml|pyproject\.toml|project\.json|nx\.json|turbo\.json)$/u;
const Package = Schema.Struct({ scripts: Schema.Record(Schema.String, Schema.String) });
const Project = Schema.Struct({ root: Schema.String, targets: Schema.Record(Schema.String, Schema.Json) });

const Graph = Schema.Struct({
	nodes: Schema.Record(Schema.String, Schema.Struct({ data: Project })),
	dependencies: Schema.Record(Schema.String, Schema.Json),
});

const Printed = Schema.Struct({ graph: Graph });
const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));

const verify = (label: string, actual: Schema.Json | undefined, expected: Schema.Json) =>
	Equal.equals(actual, expected)
		? Effect.void
		: Effect.gen(function* () {
				const wanted = yield* json(expected);
				const got = actual === undefined ? "nothing" : yield* json(actual);

				return yield* UsageError.make({
					message: `${label}: expected ${wanted}, got ${got}. Review devtools/workspace/contract.ts.`,
				});
			});

const coverage = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const paths = yield* git({ args: ["ls-files", "-coz", "--exclude-standard"] });
	const listed = Arr.filter(Str.split(paths, "\0"), (file) => manifest.test(file));
	const files = yield* Effect.filter(listed, (file) => fs.exists(file));

	yield* verify("Unexpected manifest", Arr.difference(files, manifests), []);
	yield* verify("Missing manifest", Arr.difference(manifests, files), []);

	const contents = yield* fs.readFileString("package.json");
	const actual = yield* Schema.decodeEffect(Schema.fromJsonString(Package))(contents);

	for (const [name, expected] of Rec.toEntries(scripts)) {
		yield* verify(`package.json script ${name}`, actual.scripts[name], expected);
	}

	const config = yield* fs.readFileString("nx.json");
	const settings = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Json))(config);

	yield* verify("installed nx version", nxPackage.version, "24.1.1");
	yield* verify("nx.json", settings, { analytics: false, neverConnectToCloud: true, tui: { enabled: false } });
});

const env = {
	FORCE_COLOR: "0",
	NX_CACHE_FAILURES: "false",
	NX_CACHE_PROJECT_GRAPH: "false",
	NX_DAEMON: "false",
	NX_INTERACTIVE: "false",
	NX_LOAD_DOT_ENV_FILES: "false",
	NX_NO_CLOUD: "true",
	NX_SKIP_NATIVE_FILE_CACHE: "true",
};

const nx = "node_modules/.bin/nx";

const resolved = Effect.gen(function* () {
	const printed = yield* stdoutOf({
		command: ChildProcess.make(process.execPath, [nx, "graph", "--print"], { env, extendEnv: true }),
		failed: (why, output) => UsageError.make({ message: `nx graph failed: ${why}\n${output}` }),
	});

	const { graph } = yield* Schema.decodeEffect(Schema.fromJsonString(Printed))(printed);

	yield* verify("Nx project coverage", Rec.keys(graph.nodes), [project]);
	yield* verify("Nx dependencies", graph.dependencies, { [project]: [] });

	const data = graph.nodes[project]?.data;

	yield* verify("Nx project root", data?.root, ".");
	yield* verify(
		"Nx target coverage",
		Arr.sort(Rec.keys(data?.targets ?? {}), Str.Order),
		Arr.sort(Rec.keys(targets), Str.Order),
	);

	for (const [name, expected] of Rec.toEntries(targets)) {
		yield* verify(`${project}:${name}`, data?.targets[name], expected);
	}
});

const fingerprint = stdoutOf({
	command: ChildProcess.make("bun", ["run", "boundary-inputs"]),
	failed: (why) => why,
}).pipe(
	Effect.map(Str.trim),
	Effect.filterOrFail(
		(digest) => /^[a-f0-9]{64}$/u.test(digest),
		() => "invalid boundary input digest",
	),
);

const taskEnv = Effect.all([fingerprint, closedInputs], { concurrency: 2 }).pipe(
	Effect.matchEffect({
		onFailure: (why) =>
			Effect.as(Console.error(`Running boundaries uncached: ${String(why)}`), {
				...env,
				NX_SKIP_NX_CACHE: "true",
				PI_BOUNDARY_INPUTS: "uncached",
			}),
		onSuccess: ([digest, resolution]) => Effect.succeed({ ...env, PI_BOUNDARY_INPUTS: `${digest}:${resolution}` }),
	}),
);

const program = Effect.gen(function* () {
	const [task, ...rest] = Arr.drop(process.argv, 2);

	if (rest.length > 0 || (task !== undefined && task !== "gates" && task !== "check")) {
		return yield* UsageError.make({ message: "usage: node devtools/workspace/index.ts [gates|check]" });
	}

	yield* coverage;
	yield* resolved;

	if (task === undefined) {
		return 0;
	}

	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const environment = yield* taskEnv;

	return yield* spawner.exitCode(
		ChildProcess.make(process.execPath, [nx, "run", `${project}:${task}`, "--outputStyle=static"], {
			env: environment,
			extendEnv: true,
			stdin: "inherit",
			stdout: "inherit",
			stderr: "inherit",
		}),
	);
});

runMain({ program: program.pipe(Effect.catchTag("UsageError", stopped)), failure: 2 });
