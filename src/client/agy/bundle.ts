import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equivalence from "effect/Equivalence";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Random from "effect/Random";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { SourceStamp } from "#src/client/source-stamp/index.ts";

const HookBuild = Schema.Struct({
	entry: Schema.String,
	outfile: Schema.String,
	files: Schema.Array(Schema.String),
	stamp: Schema.Finite,
});

export type HookBuild = typeof HookBuild.Type;

type HookFiles = Pick<HookBuild, "entry" | "outfile">;

class HookBundleError extends Schema.TaggedError<HookBundleError, { readonly brand: unique symbol }>()(
	"HookBundleError",
	{ bundle: Schema.String, why: Schema.String },
) {}

class HookSourcesMoved extends Schema.TaggedError<HookSourcesMoved, { readonly brand: unique symbol }>()(
	"HookSourcesMoved",
	{},
) {}

export const hookFiles = (agentDir: string): HookFiles => ({
	entry: `${agentDir}/bin/cmd/agy-hook.ts`,
	outfile: `${agentDir}/build/cmd/agy-hook.js`,
});

declare global {
	var PI_AGY_HOOK_BUILD: unknown;
}

const inlinedRecord = "globalThis.PI_AGY_HOOK_BUILD";

const decodeInlined = Schema.decodeUnknownOption(HookBuild);

export const inlinedHookBuild = () => decodeInlined(globalThis.PI_AGY_HOOK_BUILD);

const stampOf = (files: ReadonlyArray<string>) => Effect.flatMap(SourceStamp, (stamp) => stamp.of(files));

const messageOf = ({ message, position }: BuildMessage | ResolveMessage) =>
	position === null ? message : `${position.file}:${String(position.line)}:${String(position.column)}: ${message}`;

const linkedFolder = "/node_modules/";

const withoutImportMeta = Str.replaceAll("import.meta?.env", "undefined");

const bundled = Effect.fn("bundled")(function* ({
	hook: { entry, outfile },
	define,
}: {
	readonly hook: HookFiles;
	readonly define: Readonly<Record<string, string>>;
}) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const failed = (why: string) => HookBundleError.make({ bundle: outfile, why });

	const configProvider = yield* Effect.option(
		Effect.tryPromise({
			try: () => Bun.resolve("effect/ConfigProvider", path.dirname(entry)),
			catch: (error) => failed(String(error)),
		}),
	);

	const patched = yield* Effect.forEach(Option.toArray(configProvider), (file) =>
		Effect.mapBoth(fs.readFileString(file), {
			onSuccess: (text) => [file, withoutImportMeta(text)] as const,
			onFailure: (error) => failed(error.message),
		}),
	);

	const output = yield* Effect.tryPromise({
		try: () =>
			Bun.build({
				entrypoints: [entry],
				target: "bun",
				format: "cjs",
				bytecode: true,
				minify: true,
				metafile: true,
				throw: false,
				define: { ...define },
				files: Rec.fromEntries(patched),
			}),
		catch: (error) => failed(String(error)),
	});

	const script = Arr.findFirst(output.outputs, ({ kind }) => kind === "entry-point");
	const bytecode = Arr.findFirst(output.outputs, ({ kind }) => kind === "bytecode");

	if (!output.success || Option.isNone(script) || Option.isNone(bytecode) || output.metafile === undefined) {
		return yield* failed(Arr.join(Arr.map(output.logs, messageOf), "\n"));
	}

	const inputs = Arr.map(Rec.keys(output.metafile.inputs), (input) => path.resolve(input));
	const linked = Arr.filter(inputs, Str.includes(linkedFolder));
	const sources = Arr.filter(inputs, (input) => !Str.includes(linkedFolder)(input));
	const roots = Arr.dedupe(Arr.map(linked, (input) => Arr.headNonEmpty(Str.split(input, linkedFolder))));

	const manifests = yield* Effect.filter(
		Arr.flatMap(roots, (root) => [`${root}/package.json`, `${root}/bun.lock`]),
		(file) => Effect.orElseSucceed(fs.exists(file), () => false),
	);

	const text = yield* Effect.promise(() => script.value.text());
	const compiled = yield* Effect.promise(() => bytecode.value.arrayBuffer());

	return {
		inputs,
		files: Arr.sort([...sources, ...manifests], Order.String),
		script: text,
		bytecode: new Uint8Array(compiled),
	};
});

const encodeBuild = Schema.encodeEffect(Schema.fromJsonString(HookBuild));

const sameFiles = Arr.makeEquivalence(Equivalence.String);

const snapshot = Effect.fn("snapshot")(function* (hook: HookFiles) {
	const first = yield* bundled({ hook, define: {} });
	const stamp = yield* stampOf(first.files);
	const build = { ...hook, files: first.files, stamp };
	const record = yield* Effect.orDie(encodeBuild(build));
	const second = yield* bundled({ hook, define: { [inlinedRecord]: record } });

	if (!sameFiles(second.files, first.files) || (yield* stampOf(second.files)) !== stamp) {
		return yield* HookSourcesMoved.make({});
	}

	return { build, inputs: second.inputs, script: second.script, bytecode: second.bytecode };
});

export const buildHook = Effect.fn("buildHook")(function* (files: HookFiles) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const failed = (why: string) => HookBundleError.make({ bundle: files.outfile, why });

	const { build, inputs, script, bytecode } = yield* snapshot(files).pipe(
		Effect.retry({ times: 2, while: Predicate.isTagged("HookSourcesMoved") }),
		Effect.catchTag("HookSourcesMoved", () => Effect.fail(failed("its sources kept changing over 3 builds"))),
	);

	const nonce = yield* Random.nextInt;
	const temporary = `${files.outfile}.${String(nonce)}.tmp`;
	const bytecodeFile = `${files.outfile}.jsc`;

	yield* fs.makeDirectory(path.dirname(files.outfile), { recursive: true }).pipe(
		Effect.andThen(fs.writeFile(temporary, bytecode)),
		Effect.andThen(fs.rename(temporary, bytecodeFile)),
		Effect.andThen(fs.writeFileString(temporary, script)),
		Effect.andThen(fs.rename(temporary, files.outfile)),
		Effect.onError(() => Effect.ignore(fs.remove(temporary))),
		Effect.mapError((error) => failed(error.message)),
	);

	return { build, inputs };
});

export const hookDrifted = (build: HookBuild) => Effect.map(stampOf(build.files), (stamp) => stamp !== build.stamp);

export const rerunHook = ({
	outfile,
	stdin,
	env,
}: {
	readonly outfile: string;
	readonly stdin: string;
	readonly env: Readonly<Record<string, string | undefined>>;
}) => {
	const failed = (why: string) => HookBundleError.make({ bundle: outfile, why });

	return Effect.gen(function* () {
		const run = yield* Effect.try({
			try: () =>
				Bun.spawn([process.execPath, "--no-env-file", outfile], {
					stdin: new Blob([stdin]),
					env,
					stdout: "pipe",
					stderr: "inherit",
				}),
			catch: (error) => failed(String(error)),
		});

		const [code, stdout] = yield* Effect.promise(() => Promise.all([run.exited, new Response(run.stdout).text()]));

		return code === 0 ? stdout : yield* failed(`it exited with code ${String(code)}`);
	});
};
