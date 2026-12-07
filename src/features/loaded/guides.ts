import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { agentFileText, markdownIn, skillFilesIn } from "#src/client/pi/index.ts";
import { type GuideKind, guidesOf, indexOf } from "./context.ts";

export interface GuideFile {
	readonly kind: GuideKind;
	readonly name: string;
	readonly path: string;
}

export const readGuides = Effect.fn("readGuides")(function* (files: ReadonlyArray<GuideFile>) {
	const read = yield* Effect.forEach(
		files,
		(file) =>
			agentFileText(file.path).pipe(
				Effect.map((text) => [{ ...file, text }]),
				Effect.orElseSucceed(() => []),
			),
		{ concurrency: "unbounded" },
	);

	return Arr.flatten(read);
});

export const loadGuides = (files: ReadonlyArray<GuideFile>) =>
	Effect.map(readGuides(files), (read) => indexOf(guidesOf(read)));

const filesOfKind: Readonly<Record<GuideKind, typeof markdownIn>> = {
	skill: skillFilesIn,
	principle: markdownIn,
	playbook: markdownIn,
};

export const guideFilesIn = Effect.fn("guideFilesIn")(function* (kind: GuideKind, dir: string) {
	const files = yield* filesOfKind[kind](dir);

	return Arr.map(files, (file): GuideFile => ({ kind, ...file }));
});
