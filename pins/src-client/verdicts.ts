import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";

import { recordVerdict, verdictsFolder, verdictsOf } from "#src/client/github/index.ts";

const [command = ""] = process.argv.slice(2);
const root = verdictsFolder(process.env["HOME"] ?? "");

const verdict = (head: string, session: string, result: "pass" | "pass+notes" | "fail" | "incomplete") => ({
	repo: "acme/widgets",
	number: 42,
	head,
	patchId: `patch-${head}`,
	result,
	verifier: { name: "verify-1", session, model: "ent/claude-opus-5-5" },
	answer: `Verdict: ${result}\nThe "tests" ran.`,
});

const record = Effect.forEach(
	[verdict("bbb222", "s2", "fail"), verdict("aaa111", "s1", "pass+notes"), verdict("bbb222", "s1", "pass")],
	recordVerdict(root),
);

const read = Effect.all([
	verdictsOf(root)({ repo: "acme/widgets", number: 42 }),
	verdictsOf(root)({ repo: "acme/widgets", number: 7 }),
]);

const program: Effect.Effect<ReadonlyArray<unknown>, unknown, FileSystem.FileSystem> = command === "record"
	? record
	: read;

for (const line of await Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)))) {
	console.log(JSON.stringify(line));
}
