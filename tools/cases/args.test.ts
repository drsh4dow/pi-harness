import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { requestOf } from "./args.ts";
import { standard, strict, workingTree } from "./run.ts";

test("no files and no --all selects the cases on files changed since main, or since --base", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const plain = yield* requestOf([]);
			const based = yield* requestOf(["--base", "HEAD~1", "--fresh", "--strict"]);

			expect([plain, based]).toEqual([
				{ policy: standard, fresh: false, sides: [workingTree], selection: { kind: "changed", base: "main" } },
				{
					policy: strict,
					fresh: true,
					sides: [{ kind: "ref", ref: "HEAD~1" }, workingTree],
					selection: { kind: "changed", base: "HEAD~1" },
				},
			]);
		}),
	));

test("named files select by file, and --all selects every case", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const files = yield* requestOf(["a.md", "--base", "main", "b.md"]);
			const all = yield* requestOf(["--all"]);

			expect([files.selection, files.sides, all.selection]).toEqual([
				{ kind: "files", files: ["a.md", "b.md"] },
				[{ kind: "ref", ref: "main" }, workingTree],
				{ kind: "all" },
			]);
		}),
	));

test("--all with files, an unknown option, or --base without a ref is a usage error", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const errors = yield* Effect.forEach(
				[["--all", "a.md"], ["--quick"], ["--base"], ["--base", "--all"]],
				(argv) => Effect.flip(requestOf(argv)),
			);

			expect(Arr.map(errors, ({ _tag }) => _tag)).toEqual(["UsageError", "UsageError", "UsageError", "UsageError"]);
		}),
	));
