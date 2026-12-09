import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { buildHook } from "#src/client/agy/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";

export const sizeCap = 271_000;

const allowedPackages = ["effect", "@effect/platform-node", "@effect/platform-node-shared", "@earendil-works/pi-ai"];

const piAi = "@earendil-works/pi-ai";

const piAiUtils = "dist/utils/";

const linkedFolder = "/node_modules/";

const entry = "agent/bin/cmd/agy-hook.ts";

interface HookBundle {
	readonly inputs: ReadonlyArray<string>;
	readonly size: number;
	readonly bytecode: boolean;
}

interface Linked {
	readonly name: string;
	readonly file: string;
	readonly input: string;
}

const linkedOf = (input: string): Option.Option<Linked> => {
	const [, ...linked] = Str.split(input, linkedFolder);

	return Option.map(Arr.last(linked), (rest) => {
		const segments = Str.split(rest, "/");
		const width = Str.startsWith("@")(rest) ? 2 : 1;

		return {
			name: Arr.join(Arr.take(segments, width), "/"),
			file: Arr.join(Arr.drop(segments, width), "/"),
			input,
		};
	});
};

const fix = `Move the import that reaches them into a tree-shakeable sibling module, as src/client/pi/runtime/index.ts holds pi's runtime, so agy-hook stays light. agy-hook may link only ${Arr.join(allowedPackages, ", ")}, and of ${piAi} only ${piAiUtils}.`;

export const problemsOf = ({ inputs, size, bytecode }: HookBundle): ReadonlyArray<string> => {
	const linked = Arr.getSomes(Arr.map(inputs, linkedOf));

	const foreign = Arr.dedupeWith(
		Arr.filter(linked, ({ name }) => !Arr.contains(allowedPackages, name)),
		(left: Linked, right: Linked) => left.name === right.name,
	);

	const heavy = Arr.filter(linked, ({ name, file }) => name === piAi && !Str.startsWith(piAiUtils)(file));

	const imports = [
		...Arr.map(foreign, ({ name, input }) => `agy-hook links ${name}, a package outside its list, through ${input}.`),
		...Arr.map(heavy, ({ file, input }) => `agy-hook links ${piAi}/${file}, outside ${piAiUtils}, through ${input}.`),
	];

	const missing = bytecode ? [] : ["Bun emitted no agy-hook.js.jsc bytecode file beside agy-hook.js."];

	const oversized =
		size > sizeCap ? [`agy-hook.js is ${String(size)} bytes, over the cap of ${String(sizeCap)}.`] : [];

	return [...imports, ...(imports.length > 0 ? [fix] : []), ...missing, ...oversized];
};

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const folder = yield* fs.makeTempDirectoryScoped({ prefix: "pi-hook-bundle-" });
	const outfile = path.join(folder, "agy-hook.js");

	const { inputs } = yield* buildHook({ entry: path.resolve(entry), outfile });
	const { size } = yield* fs.stat(outfile);

	const jsc = yield* Effect.option(fs.stat(`${outfile}.jsc`));
	const bytecode = Option.exists(jsc, (info) => Number(info.size) > 0);

	const problems = problemsOf({ inputs, size: Number(size), bytecode });

	if (problems.length > 0) {
		yield* Console.error(Arr.join(problems, "\n"));
		process.exitCode = 1;
	}
});

const services = Layer.provideMerge(sourceStampLayer, NodeServices.layer);

if (import.meta.main) {
	NodeRuntime.runMain(program.pipe(Effect.scoped, Effect.provide(services)));
}
