import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

import { repoRoot } from "#src/client/brief-sources/index.ts";
import { loadProjectContextFiles } from "#src/client/pi/index.ts";

export const projectFiles = Effect.fn("projectFiles")(function* (cwd: string, agentDir: string) {
	const path = yield* Path.Path;
	const top = yield* repoRoot(cwd);

	const scope = path.join(
		Option.getOrElse(top, () => cwd),
		path.sep,
	);

	return Arr.filter(
		loadProjectContextFiles({ cwd, agentDir }),
		(file) => path.dirname(file.path) === path.resolve(agentDir) || Str.startsWith(scope)(file.path),
	);
});
