import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";

const repo = Str.replace(/\/devtools\/gates$/u, "")(import.meta.dirname);

const Paths = Schema.Array(Schema.String);

const PackageJson = Schema.Struct({
	scripts: Schema.Record(Schema.String, Schema.String),
	checkInputs: Schema.Record(Schema.String, Paths),
});

const Tsconfig = Schema.Struct({ include: Paths, exclude: Paths });

const Knip = Schema.Struct({ project: Paths, ignore: Paths });

const GraphProbe = Schema.fromJsonString(Schema.Struct({ coreFolders: Paths, core: Schema.Array(Schema.Boolean) }));

type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner | Scope.Scope;

const passes = <Failure>(check: Effect.Effect<void, Failure, Services>): Promise<void> =>
	Effect.runPromise(check.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));

const jsoncOf = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(`${repo}/${file}`)).pipe(
		Effect.map((text) => Bun.JSONC.parse(text)),
	);

const packageJson = Effect.flatMap(jsoncOf("package.json"), Schema.decodeUnknownEffect(PackageJson));
const tsconfig = Effect.flatMap(jsoncOf("tsconfig.json"), Schema.decodeUnknownEffect(Tsconfig));
const knip = Effect.flatMap(jsoncOf("knip.jsonc"), Schema.decodeUnknownEffect(Knip));

const folderOf = (path: string) => Str.replace(/\/+$/u, "")(Str.replace(/^\.\//u, "")(path));

const sorted = (paths: ReadonlyArray<string>) => Arr.sort(Arr.dedupe(Arr.map(paths, folderOf)), Str.Order);

const sourceRoots = Effect.map(tsconfig, ({ include }) => sorted(include));

const foldersAmong = (words: ReadonlyArray<string>) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.filter(sorted(words), (word) =>
			Effect.map(
				Effect.option(fs.stat(`${repo}/${word}`)),
				Option.exists((info) => info.type === "Directory"),
			),
		),
	);

const namesARoot = (roots: ReadonlyArray<string>) => (paths: ReadonlyArray<string>) =>
	Arr.some(paths, (path) => Arr.contains(roots, folderOf(path)));

const globRoot = (glob: string) => {
	const segments = Str.split(Str.replace(/!$/u, "")(glob), "/");

	return Arr.join(
		Arr.takeWhile(segments, (segment) => !/[*?[{]/u.test(segment)),
		"/",
	);
};

const stdoutOf = (command: string, args: ReadonlyArray<string>, env: Readonly<Record<string, string>> = {}) =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
		spawner.string(ChildProcess.make(command, args, { cwd: repo, env, extendEnv: true })),
	);

test("every package.json script that names a source root names the tsconfig roots, as lint, boundaries, sg and width do", () =>
	passes(
		Effect.gen(function* () {
			const roots = yield* sourceRoots;
			const { scripts } = yield* packageJson;

			const folders = yield* Effect.forEach(Rec.toEntries(scripts), ([name, script]) =>
				Effect.map(foldersAmong(Str.split(script, " ")), (named) => ({ name, named })),
			);

			const naming = Arr.filter(folders, ({ named }) => namesARoot(roots)(named));
			const names = Arr.map(naming, ({ name }) => name);

			expect(Arr.difference(["boundaries", "lint", "sg", "width"], names)).toEqual([]);

			for (const { name, named } of naming) {
				expect({ name, named }).toEqual({ name, named: roots });
			}
		}),
	));

test("every checkInputs list that watches a source root watches all of them", () =>
	passes(
		Effect.gen(function* () {
			const roots = yield* sourceRoots;
			const { checkInputs } = yield* packageJson;

			const watching = Arr.filter(Rec.toEntries(checkInputs), ([, paths]) => namesARoot(roots)(paths));
			const gates = Arr.map(watching, ([gate]) => gate);

			expect(Arr.difference(["boundaries", "knip", "lint", "sg", "width"], gates)).toEqual([]);

			for (const [gate, paths] of watching) {
				expect({ gate, missing: Arr.difference(roots, sorted(paths)) }).toEqual({ gate, missing: [] });
			}
		}),
	));

test("the default test run of devtools/test.sh covers the tsconfig roots", () =>
	passes(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const roots = yield* sourceRoots;
			const fakeBin = yield* fs.makeTempDirectoryScoped();
			const path = yield* Config.String("PATH");

			yield* fs.writeFileString(`${fakeBin}/bun`, `#!/bin/sh\nprintf '%s\\n' "$@"\n`);
			yield* fs.chmod(`${fakeBin}/bun`, 0o755);

			const bunArgs = yield* stdoutOf("sh", ["devtools/test.sh"], { PATH: `${fakeBin}:${path}` });
			const folders = yield* foldersAmong(Str.split(Str.trim(bunArgs), "\n"));

			expect(folders).toEqual(roots);
		}),
	));

test("knip's project globs reach the tsconfig roots, and knip ignores every folder tsconfig excludes", () =>
	passes(
		Effect.gen(function* () {
			const roots = yield* sourceRoots;
			const { exclude } = yield* tsconfig;
			const { project, ignore } = yield* knip;

			const included = Arr.filter(project, (glob) => !Str.startsWith("!")(glob));

			expect(sorted(Arr.map(included, globRoot))).toEqual(roots);

			for (const folder of exclude) {
				const ignored = Arr.some(ignore, (glob) => new Bun.Glob(glob).match(`${folder}/a.ts`));

				expect({ folder, ignored }).toEqual({ folder, ignored: true });
			}
		}),
	));

const graphProbe = `import { coreFolders, isCore } from "#devtools/affected/graph.ts";
console.log(JSON.stringify({ coreFolders, core: process.argv.slice(1).map(isCore) }));`;

test("the affected test selector treats the tsconfig roots as core and leaves out what tsconfig excludes", () =>
	passes(
		Effect.gen(function* () {
			const roots = yield* sourceRoots;
			const { exclude } = yield* tsconfig;

			const probes = Arr.map([...roots, ...exclude], (folder) => `${folder}/a.ts`);

			const answer = yield* Effect.flatMap(
				stdoutOf("bun", ["-e", graphProbe, ...probes]),
				Schema.decodeUnknownEffect(GraphProbe),
			);

			expect(sorted(answer.coreFolders)).toEqual(roots);
			expect(answer.core).toEqual([...Arr.map(roots, () => true), ...Arr.map(exclude, () => false)]);
		}),
	));
