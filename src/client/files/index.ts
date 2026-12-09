import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as PlatformError from "effect/PlatformError";
import * as Random from "effect/Random";

type FileWrite = { readonly path: string; readonly mode?: number } & (
	| { readonly text: string; readonly bytes?: never }
	| { readonly bytes: Uint8Array; readonly text?: never }
);

export const writeAtomic = ({
	path,
	mode,
	...content
}: FileWrite): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const nonce = yield* Random.nextInt;
		const temporary = `${path}.${String(nonce)}.tmp`;
		const options = mode === undefined ? {} : { mode };

		const written =
			content.bytes === undefined
				? fs.writeFileString(temporary, content.text, options)
				: fs.writeFile(temporary, content.bytes, options);

		yield* written.pipe(
			Effect.andThen(fs.rename(temporary, path)),
			Effect.onError(() => Effect.ignore(fs.remove(temporary))),
		);
	});
