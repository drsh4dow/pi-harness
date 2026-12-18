import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { type Options, begin } from "#devtools/guide-routing/contract.ts";

export const fixture = Effect.fn("fixture")(function* ({ out, model }: Options) {
	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.makeTempDirectoryScoped();

	yield* fs.makeDirectory(out);

	const trial = begin({
		provider: "offline",
		home,
		repo: `${home}/parcel`,
		out,
		model,
		env: { HOME: home },
		base: "base",
		revision: "revision",
	});

	trial.sessions = [{ type: "session", id: "parcel" }];

	return trial;
});
