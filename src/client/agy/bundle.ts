import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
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
	entry: `${agentDir}/bin/agy-hook.ts`,
	outfile: `${agentDir}/build/agy-hook.js`,
});

const recordKey = "PI_AGY_HOOK_BUILD";

const decodeInlined = Schema.decodeUnknownOption(Schema.Struct({ [recordKey]: HookBuild }));

export const inlinedHookBuild = () => Option.map(decodeInlined(globalThis), (inlined) => inlined[recordKey]);

const stampOf = (files: ReadonlyArray<string>) => Effect.flatMap(SourceStamp, (stamp) => stamp.of(files));

const messageOf = ({ message, position }: BuildMessage | ResolveMessage) =>
	position === null ? message : `${position.file}:${String(position.line)}:${String(position.column)}: ${message}`;

const linkedFolder = "/node_modules/";

const bundled = Effect.fn("bundled")(function* ({ entry, outfile }: HookFiles) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const failed = (why: string) => HookBundleError.make({ bundle: outfile, why });

	const output = yield* Effect.tryPromise({
		try: () => Bun.build({ entrypoints: [entry], target: "bun", minify: true, metafile: true, throw: false }),
		catch: (error) => failed(String(error)),
	});

	const [script] = output.outputs;

	if (!output.success || script === undefined || output.metafile === undefined) {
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

	const files = Arr.sort([...sources, ...manifests], Order.String);

	return { inputs, files, text: yield* Effect.promise(() => script.text()) };
});

const snapshot = Effect.fn("snapshot")(function* (files: HookFiles) {
	const first = yield* bundled(files);
	const stamp = yield* stampOf(first.files);
	const second = yield* bundled(files);

	if ((yield* stampOf(second.files)) !== stamp) {
		return yield* HookSourcesMoved.make({});
	}

	return { build: { ...files, files: second.files, stamp }, inputs: second.inputs, text: second.text };
});

const encodeBuild = Schema.encodeEffect(Schema.fromJsonString(HookBuild));

const pragma = "// @bun\n";

export const buildHook = Effect.fn("buildHook")(function* (files: HookFiles) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const failed = (why: string) => HookBundleError.make({ bundle: files.outfile, why });

	const { build, inputs, text } = yield* snapshot(files).pipe(
		Effect.retry({ times: 2, while: Predicate.isTagged("HookSourcesMoved") }),
		Effect.catchTag("HookSourcesMoved", () => Effect.fail(failed("its sources kept changing over 3 builds"))),
	);

	const record = yield* Effect.orDie(encodeBuild(build));
	const body = Str.startsWith(pragma)(text) ? Str.slice(pragma.length)(text) : text;
	const temporary = `${files.outfile}.${String(process.pid)}.tmp`;

	yield* fs.makeDirectory(path.dirname(files.outfile), { recursive: true }).pipe(
		Effect.andThen(fs.writeFileString(temporary, `${pragma}globalThis.${recordKey}=${record};\n${body}`)),
		Effect.andThen(fs.rename(temporary, files.outfile)),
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
