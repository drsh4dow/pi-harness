import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { type MarkdownFile, agentFileText } from "#src/client/pi/index.ts";
import { indexOf } from "./context.ts";

export const readGuides = (files: ReadonlyArray<MarkdownFile>) =>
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
