import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";

import { git } from "#src/client/git/index.ts";

const [repo = ""] = process.argv.slice(2);
const at = (...args: Array<string>) => ["-C", repo, ...args];

const program = Effect.gen(function* () {
	const blob = yield* git({ args: at("hash-object", "-w", "--stdin"), input: "pinned bytes\n" });
	const shown = yield* git({ args: at("cat-file", "-p", blob.trim()) });
	const index = `${repo}/.git/other-index`;
	const added = yield* git({ args: at("add", "--all"), env: { GIT_INDEX_FILE: index } });
	const tree = yield* git({ args: at("write-tree"), env: { GIT_INDEX_FILE: index } });
	const failed = yield* Effect.flip(git({ args: at("cat-file", "-p", "0000000000000000000000000000000000000001") }));

	return [blob, shown, added, tree, { tag: failed._tag, args: failed.args, why: failed.why }];
});

for (const line of await Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)))) {
	console.log(JSON.stringify(line));
}
