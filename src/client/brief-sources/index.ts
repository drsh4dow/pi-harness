import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

class SourceRefused extends Schema.TaggedError<SourceRefused, { readonly brand: unique symbol }>()("SourceRefused", {
	path: Schema.String,
	why: Schema.Literals([
		"AlreadyExists",
		"BadArgument",
		"BadResource",
		"Busy",
		"DirectoryNotEmpty",
		"InvalidData",
		"NotFound",
		"PermissionDenied",
		"TimedOut",
		"UnexpectedEof",
		"Unknown",
		"WouldBlock",
		"WriteZero",
		"not a folder",
	]),
}) {}

export class BriefSources extends Context.Service<
	BriefSources,
	{
		readonly read: (file: string) => Effect.Effect<string, SourceRefused>;
		readonly readIfPresent: (file: string) => Effect.Effect<Option.Option<string>, SourceRefused>;
		readonly list: (folder: string) => Effect.Effect<ReadonlyArray<string>, SourceRefused>;
		readonly realFolder: (folder: string) => Effect.Effect<string, SourceRefused>;
	}
>()("pi-harness/client/brief-sources/BriefSources") {}

const refused = (path: string, error: PlatformError.PlatformError): SourceRefused =>
	SourceRefused.make({ path, why: error.reason._tag });

export const repoRoot = Effect.fn("repoRoot")(function* (folder: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	let dir = folder;

	while (true) {
		const found = yield* fs.exists(path.join(dir, ".git"));

		if (found) {
			return Option.some(dir);
		}

		const parent = path.dirname(dir);

		if (parent === dir) {
			return Option.none<string>();
		}

		dir = parent;
	}
});

export const briefSourcesLayer: Layer.Layer<BriefSources, never, FileSystem.FileSystem> = Layer.effect(
	BriefSources,
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		return BriefSources.of({
			read: (file) => Effect.mapError(fs.readFileString(file), (error) => refused(file, error)),
			readIfPresent: (file) =>
				fs.readFileString(file).pipe(
					Effect.asSome,
					Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
					Effect.mapError((error) => refused(file, error)),
				),
			list: (folder) => Effect.mapError(fs.readDirectory(folder), (error) => refused(folder, error)),
			realFolder: (folder) =>
				Effect.gen(function* () {
					const real = yield* Effect.mapError(fs.realPath(folder), (error) => refused(folder, error));
					const info = yield* Effect.mapError(fs.stat(real), (error) => refused(folder, error));

					return info.type === "Directory"
						? real
						: yield* SourceRefused.make({ path: folder, why: "not a folder" });
				}),
		});
	}),
);
