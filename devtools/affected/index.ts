import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Predicate from "effect/Predicate";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { git } from "#src/client/git/index.ts";
import { coreFolders, graphOf, isCore } from "./graph.ts";
import { selectionOf } from "./selection.ts";

const root = Str.replace(/\/devtools\/affected$/u, "")(import.meta.dirname);
const usage = "usage: bun run test:affected [--base <git-ref>]";

class UsageError extends Schema.TaggedError<UsageError, { readonly brand: unique symbol }>()("UsageError", {
	message: Schema.String,
}) {}

const baseOf = (argv: ReadonlyArray<string>) => {
	if (Arr.isReadonlyArrayEmpty(argv)) {
		return Effect.succeed("main");
	}

	const [flag, base] = argv;

	return flag === "--base" && base !== undefined && argv.length === 2
		? Effect.succeed(base)
		: UsageError.make({ message: usage });
};

const filesOf = (args: ReadonlyArray<string>) =>
	Effect.map(git({ args: ["-C", root, ...args] }), (out) => Arr.filter(Str.split(out, "\0"), Str.isNonEmpty));

const changedSince = Effect.fn("changedSince")(function* (base: string) {
	const mergeBase = yield* git({ args: ["-C", root, "merge-base", "HEAD", base] });

	const [tracked, untracked] = yield* Effect.all(
		[
			filesOf(["diff", "-z", "--name-only", "--no-renames", Str.trim(mergeBase)]),
			filesOf(["ls-files", "-z", "--others", "--exclude-standard"]),
		],
		{ concurrency: 2 },
	);

	return Arr.dedupe([...tracked, ...untracked]);
});

const coreListing = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...coreFolders];

const coreSources = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const listed = yield* filesOf(coreListing);

	const modules = Arr.filter(listed, (file) => isCore(file) && Str.endsWith(".ts")(file));

	const read = yield* Effect.forEach(
		modules,
		(file) => Effect.option(Effect.map(fs.readFileString(`${root}/${file}`), (code) => [file, code] as const)),
		{ concurrency: 32 },
	);

	return new Map(Arr.getSomes(read));
});

const testsRun = (paths: ReadonlyArray<string>) =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
		spawner.exitCode(
			ChildProcess.make("sh", ["devtools/test.sh", ...paths], {
				cwd: root,
				stdin: "inherit",
				stdout: "inherit",
				stderr: "inherit",
			}),
		),
	);

const program = Effect.gen(function* () {
	const base = yield* baseOf(Arr.drop(process.argv, 2));
	const [changed, sources] = yield* Effect.all([changedSince(base), coreSources], { concurrency: 2 });
	const selection = selectionOf({ graph: graphOf(sources), changed });
	const files = `${String(changed.length)} ${changed.length === 1 ? "file" : "files"} changed since ${base}`;

	if (selection.kind === "none") {
		yield* Console.log(`test:affected: no core test reaches the ${files}`);

		return 0;
	}

	if (selection.kind === "all") {
		yield* Console.log(`test:affected: all core tests, since ${selection.reason}`);

		return yield* testsRun([]);
	}

	yield* Console.log(`test:affected: ${String(selection.tests.length)} tests from the ${files}`);

	return yield* testsRun(Arr.map(selection.tests, (test) => `./${test}`));
});

const stopped = (error: { readonly message: string }) => Effect.as(Console.error(error.message), 2);

const exitCode: Runtime.Teardown = (exit, onExit) => {
	if (Exit.isSuccess(exit)) {
		onExit(Predicate.isNumber(exit.value) ? exit.value : 2);
	} else {
		onExit(Cause.hasInterruptsOnly(exit.cause) ? 130 : 2);
	}
};

NodeRuntime.runMain(
	program.pipe(
		Effect.catchTags({
			UsageError: stopped,
			GitError: ({ args, why }) => stopped({ message: `${Arr.join(args, " ")}: ${why}` }),
			PlatformError: stopped,
		}),
		Effect.provide(NodeServices.layer),
	),
	{ teardown: exitCode },
);
