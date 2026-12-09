import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import type { Run } from "./run/index.ts";

export const withScratchRepo = <Value, Failure, Services>({
	run,
	folder,
	within,
}: {
	readonly run: Run;
	readonly folder: string;
	readonly within: (repo: string) => Effect.Effect<Value, Failure, Services>;
}) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const outsideTmp = `${yield* Config.String("HOME")}/.cache/${folder}`;

		yield* fs.makeDirectory(outsideTmp, { recursive: true });

		const repo = yield* fs.makeTempDirectory({ directory: outsideTmp, prefix: "repo-" });

		yield* run.exec(["git", "init", "-q"]);
		yield* run.exec(["git", "config", "user.email", "scenario@example.invalid"]);
		yield* run.exec(["git", "config", "user.name", "Scenario"]);

		return yield* Effect.ensuring(within(repo), Effect.ignore(fs.remove(repo, { recursive: true })));
	});
