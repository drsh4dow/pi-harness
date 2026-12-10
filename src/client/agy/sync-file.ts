import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";

import { writeAtomic } from "#src/client/files/index.ts";

export const syncFile = ({
	path,
	text,
}: {
	readonly path: string;
	readonly text: string;
}): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const paths = yield* Path.Path;

		const current = yield* fs.readFileString(path).pipe(
			Effect.asSome,
			Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
		);

		if (Option.contains(current, text)) {
			return;
		}

		yield* fs.makeDirectory(paths.dirname(path), { recursive: true });
		yield* writeAtomic({ path, text });
	});
