import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { git } from "#src/client/git/index.ts";

export interface Worktree {
	readonly repo: string;
	readonly root: string;
	readonly prefix: string;
	readonly tree: string;
}

const gitAt = (args: ReadonlyArray<string>, at: { readonly cwd: string; readonly index?: string }) =>
	Effect.option(
		git({ args: ["-C", at.cwd, ...args], env: at.index === undefined ? {} : { GIT_INDEX_FILE: at.index } }),
	);

const indexCopy = (index: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = yield* fs.makeTempDirectoryScoped();
		const copy = `${folder}/index`;
		const exists = yield* fs.exists(index);

		if (exists) {
			yield* fs.copyFile(index, copy);
		}

		return copy;
	});

const treeOf = ({ root, index }: { readonly root: string; readonly index: string }) =>
	Effect.gen(function* () {
		const copy = yield* indexCopy(index);
		const added = yield* gitAt(["add", "--all"], { cwd: root, index: copy });

		if (Option.isNone(added)) {
			return Option.none();
		}

		const written = yield* gitAt(["write-tree"], { cwd: root, index: copy });

		return Option.map(written, Str.trim);
	});

export const fileAt =
	({ root, tree }: Worktree) =>
	(path: string) =>
		gitAt(["cat-file", "blob", `${tree}:${path}`], { cwd: root });

export const entriesAt =
	({ root, tree }: Worktree) =>
	(paths: ReadonlyArray<string>) =>
		gitAt(["ls-tree", "--full-tree", tree, "--", ...paths], { cwd: root });

const optOut = Schema.Struct({ checkReceipts: Schema.Literal(false) }).pipe(Schema.fromJsonString, Schema.decodeOption);

const receiptsEnabled = (root: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.match(fs.readFileString(`${root}/package.json`), {
			onFailure: (error) => Predicate.isTagged(error.reason, "NotFound"),
			onSuccess: (text) => Option.isNone(optOut(text)),
		}),
	);

const locate = [
	"rev-parse",
	"--path-format=absolute",
	"--show-toplevel",
	"--show-prefix",
	"--git-path",
	"index",
	"--git-common-dir",
];

export const worktreeAt = (
	cwd: string,
): Effect.Effect<
	Option.Option<Worktree>,
	PlatformError.PlatformError,
	ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> =>
	Effect.scoped(
		Effect.gen(function* () {
			const found = yield* gitAt(locate, { cwd });

			if (Option.isNone(found)) {
				return Option.none();
			}

			const [root, prefix = "", index = "", repo = ""] = Str.split(found.value, "\n");

			if (!(yield* receiptsEnabled(root))) {
				return Option.none();
			}

			const tree = yield* treeOf({ root, index });

			return Option.map(tree, (written) => ({ repo, root, prefix, tree: written }));
		}),
	);
