import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { type MarkdownFile, agentFileText, markdownIn } from "#src/client/pi/index.ts";
import { type GuideKind, indexOf } from "./context.ts";

export const readGuides = <File extends MarkdownFile>(files: ReadonlyArray<File>) =>
	Effect.forEach(
		files,
		(file) =>
			agentFileText(file.path).pipe(
				Effect.map((text) => [{ ...file, text }]),
				Effect.orElseSucceed(() => []),
			),
		{ concurrency: "unbounded" },
	).pipe(Effect.map(Arr.flatten));

export const skillIndex = (files: ReadonlyArray<MarkdownFile>) => Effect.map(readGuides(files), indexOf);

export interface GuideFile extends MarkdownFile {
	readonly kind: GuideKind;
}

export const guideFilesIn = Effect.fn("guideFilesIn")(function* (kind: Exclude<GuideKind, "skill">, dir: string) {
	const files = yield* markdownIn(dir);

	return Arr.map(files, (file): GuideFile => ({ kind, ...file }));
});
