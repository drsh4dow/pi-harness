import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { type MarkdownFile, agentFileText, markdownFilesIn } from "#src/client/pi/index.ts";
import { type GuideKind, indexOf } from "./context.ts";

export const readGuides = <File extends MarkdownFile>(files: ReadonlyArray<File>) =>
	Effect.forEach(
		files,
		(file) =>
			agentFileText(file.path).pipe(
				Effect.map((text) => [{ ...file, text }]),
				Effect.orElseSucceed(() => []),
			),
		{ concurrency: 16 },
	).pipe(Effect.map(Arr.flatten));

const ofKind = (kind: GuideKind) => (file: MarkdownFile) => ({ ...file, kind });

export const loadGuideIndex = Effect.fn("loadGuideIndex")(function* ({
	agentDir,
	skills,
}: {
	readonly agentDir: string;
	readonly skills: ReadonlyArray<MarkdownFile>;
}) {
	const [principles, playbooks] = yield* Effect.all([
		markdownFilesIn(`${agentDir}/pstack/principles`),
		markdownFilesIn(`${agentDir}/pstack/playbooks`),
	]);

	const guides = yield* readGuides([
		...Arr.map(skills, ofKind("skill")),
		...Arr.map(principles, ofKind("principle")),
		...Arr.map(playbooks, ofKind("playbook")),
	]);

	return indexOf(guides);
});
