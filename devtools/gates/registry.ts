import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const casesFolder = "devtools/cases/cases";
const registryPath = `${casesFolder}/index.ts`;
const entryExport = "cases";
const entryType = "PromptCase";
const entryTypeModule = "#devtools/cases/run.ts";

const importName = (name: string) => {
	const [first, ...rest] = Str.split(name, "-");

	return Arr.join([first, ...Arr.map(rest, Str.capitalize)], "");
};

const isCaseFile = (file: string) =>
	Str.endsWith(".ts")(file) && file !== "index.ts" && !Str.endsWith(".test.ts")(file);

const caseNames = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const files = yield* fs.readDirectory(casesFolder);
	const names = Arr.map(Arr.filter(files, isCaseFile), Str.replace(/\.ts$/u, ""));

	return Arr.sort(names, Str.Order);
});

const registryOf = (names: ReadonlyArray<string>) => {
	const imports = Arr.map(names, (name) => `import { ${importName(name)} } from "./${name}.ts";\n`);

	const entries = Arr.join(
		Arr.map(names, (name) => `...${importName(name)}`),
		", ",
	);

	return Arr.join(
		[
			`import type { ${entryType} } from "${entryTypeModule}";\n`,
			...imports,
			`\nexport const ${entryExport}: ReadonlyArray<${entryType}> = [${entries}];\n`,
		],
		"",
	);
};

const formatted = (text: string) =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) => {
		const stdin = Stream.encodeText(Stream.make(text));

		return spawner.string(
			ChildProcess.make("node_modules/.bin/oxfmt", [`--stdin-filepath=${registryPath}`], { stdin }),
		);
	});

const drift = `${registryPath} differs from the reserved files ${casesFolder}/<name>.ts. Add or remove a case file that exports a const named for the file, then run bun devtools/gates/registry.ts. Never edit ${registryPath} by hand.`;

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const names = yield* caseNames;
	const expected = yield* formatted(registryOf(names));

	if (!Arr.contains(process.argv, "--check")) {
		yield* fs.writeFileString(registryPath, expected);

		return;
	}

	const current = yield* Effect.orElseSucceed(fs.readFileString(registryPath), () => "");

	if (current !== expected) {
		yield* Console.error(drift);
		process.exitCode = 1;
	}
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
