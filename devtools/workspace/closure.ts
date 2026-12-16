import { cruise } from "dependency-cruiser";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { sha256Hex } from "#src/primitives/hash.ts";
import { roots } from "./contract.ts";

const sources = Str.split(roots, " ");

const options = {
	parser: "swc",
	tsPreCompilationDeps: true,
	tsConfig: { fileName: "tsconfig.json" },
	doNotFollow: { path: "node_modules" },
	exclude: { path: "^devtools/(oxlint/anti-slop|oxlint/fixtures|gates/fixtures)/" },
} as const;

const read = Schema.decodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)));

const inSource = (file: string) => Arr.some(sources, (source) => Str.startsWith(`${source}/`)(file));

export const closedInputs = Effect.fn("closedInputs")(function* (digest: string) {
	const fs = yield* FileSystem.FileSystem;
	const config = yield* fs.readFileString(".dependency-cruiser.json").pipe(Effect.flatMap(read));
	const ts = yield* fs.readFileString("tsconfig.json").pipe(Effect.flatMap(read));

	if ("extends" in config || "extends" in ts || !Equal.equals(config["options"], options)) {
		return yield* Effect.fail("unreviewed boundary resolution settings");
	}

	const { output } = yield* Effect.tryPromise({
		try: () =>
			cruise([...sources], {
				...options,
				skipAnalysisNotInRules: true,
				doNotFollow: { path: `node_modules|^(?!(?:${Arr.join(sources, "|")})/)` },
			}),
		catch: (why) => `boundary resolution failed: ${String(why)}`,
	});

	if (Predicate.isString(output) || output.modules.length === 0) {
		return yield* Effect.fail("missing boundary inputs");
	}

	const paths: Array<string> = [];

	for (const { source, dependencies } of output.modules) {
		for (const { coreModule, couldNotResolve, resolved } of dependencies) {
			if (!coreModule && !couldNotResolve && !inSource(resolved) && !/(?:^|\/)node_modules\//u.test(resolved)) {
				return yield* Effect.fail(`outside boundary inputs: ${source} → ${resolved}`);
			}

			paths.push(resolved);
		}
	}

	const resolution = yield* sha256Hex(Arr.join(paths, "\0"));

	return `${digest}:${resolution}`;
});
