import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as Scope from "effect/Scope";

import { controlSocketOf, listen, reachable, request } from "#src/client/pi/index.ts";

const [command = ""] = process.argv.slice(2);
const path = controlSocketOf(process.env, { pid: 4242, uid: 1000 });

const handle = (line: string) => Effect.succeed(`answered ${JSON.stringify(line)}`);

const serve = Effect.gen(function* () {
	yield* listen({ path, handle });

	const mode = (yield* Effect.promise(() => Bun.$`stat -c %a ${path}`.text())).trim();
	const replies = yield* Effect.forEach(['{"ask":"status"}', "second line"], (line) => request({ path, line }));

	return [path, mode, yield* reachable(path), ...replies];
});

const after = Effect.map(reachable(path), (open) => [path, open]);

const refused = Effect.map(Effect.flip(listen({ path, handle })), ({ _tag, path: at, why }) => [_tag, at, why]);

const programs: Readonly<
	Record<string, Effect.Effect<ReadonlyArray<unknown>, unknown, FileSystem.FileSystem | Path.Path | Scope.Scope>>
> = {
	serve: Effect.scoped(serve),
	after,
	refused,
};
const program = programs[command] ?? Effect.die(`unknown command ${command}`);

for (const line of await Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(NodeServices.layer)))) {
	console.log(JSON.stringify(line));
}
