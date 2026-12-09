import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

type Reader = "person" | "agent";

const readers = { USER_INPUT: "person", GENERIC: "agent" } satisfies Readonly<Record<string, Reader>>;

const Row = Schema.Struct({ type: Schema.String, content: Schema.String });

export const decodeTranscriptRow: (line: string) => Option.Option<typeof Row.Type> = Schema.decodeUnknownOption(
	Schema.fromJsonString(Row),
);

export const withoutLineNumbers: (text: string) => string = Str.replaceAll(/^\d+: /gmu, "");

const seenIn = (line: string) =>
	Option.flatMap(decodeTranscriptRow(line), ({ type, content }) =>
		Option.map(Rec.get<string, Reader>(readers, type), (by) => ({ text: withoutLineNumbers(content), by })),
	);

export const transcriptTexts = (
	transcriptPath: string,
): Effect.Effect<
	ReadonlyArray<{ readonly text: string; readonly by: Reader }>,
	PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		const text = yield* fs
			.readFileString(path.join(path.dirname(transcriptPath), "transcript_full.jsonl"))
			.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("")));

		return Arr.getSomes(Arr.map(Str.split(text, "\n"), seenIn));
	});
