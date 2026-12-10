import { beforeAll, expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";
import { linesOf } from "#src/primitives/text.ts";

const scratch = scratchFolder("diff-size-test");

const repo = `${scratch}/repo`;

const git = (...args: ReadonlyArray<string>) =>
	Effect.promise(() =>
		Bun.$`git -C ${repo} -c user.name=t -c user.email=t@t -c commit.gpgsign=false ${args}`.quiet().text(),
	);

const commitFiles = (files: Readonly<Record<string, string | Uint8Array>>) =>
	Effect.gen(function* () {
		yield* Effect.forEach(Rec.toEntries(files), ([path, body]) =>
			Effect.promise(() => Bun.write(`${repo}/${path}`, body)),
		);
		yield* git("add", ".");
		yield* git("commit", "-q", "-m", "files");
	});

const baseCommit = Effect.gen(function* () {
	yield* Effect.promise(() => Bun.$`git init -q -b main ${repo}`.quiet());
	yield* commitFiles({
		".gitattributes": "gen.ts linguist-generated\nprompts/*.md -linguist-documentation\n",
		"src/app.ts": "a\nb\n",
	});

	return yield* Effect.map(git("rev-parse", "--short=7", "HEAD"), Str.trim);
});

const branchFromBase = Effect.gen(function* () {
	yield* git("checkout", "-q", "-b", "work");
	yield* commitFiles({
		"src/app.ts": "a\nc\nd\n",
		"src/app.test.ts": "t\nt\nt\n",
		"README.md": "read me\n",
		"prompts/role.md": "you are\nan agent\n",
		"bun.lock": "l\nl\nl\nl\n",
		"gen.ts": "g\ng\ng\ng\ng\n",
		"logo.png": new Uint8Array([0, 1, 2, 0, 255]),
	});

	yield* git("checkout", "-q", "main");
	yield* commitFiles({ "src/later.ts": "on main after the branch\n" });
	yield* git("checkout", "-q", "work");
	yield* git("update-ref", "refs/remotes/origin/main", "main");
	yield* git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
});

const built = { base: "" };

beforeAll(() =>
	Effect.runPromise(
		Effect.gen(function* () {
			built.base = yield* baseCommit;
			yield* branchFromBase;
		}),
	),
);

const diffSize = (cwd: string, args: ReadonlyArray<string>) =>
	Effect.map(
		spawned({
			command: [`${import.meta.dirname}/../diff-size`, ...args],
			cwd,
			env: { ...Bun.env, GIT_CEILING_DIRECTORIES: scratch },
		}),
		({ code, stdout, stderr }) => ({ code, lines: linesOf(`${stdout}${stderr}`) }),
	);

test.each([
	{ name: "sizes the branch against the base it names", args: ["main"] },
	{ name: "sizes the branch against the default branch when it names no base", args: [] },
])("diff-size $name, by kind of path, from the merge base", ({ args }) =>
	Effect.gen(function* () {
		const got = yield* diffSize(repo, args);

		expect(got).toEqual({
			code: 0,
			lines: [`size: production +4 -1, tests +3 -0, docs +1 -0, other +9 -0 (base ${built.base})`],
		});
	}).pipe(Effect.runPromise),
);

test("diff-size sizes the head it names in place of HEAD", () =>
	Effect.gen(function* () {
		const got = yield* diffSize(repo, ["work", "main"]);

		expect(got).toEqual({
			code: 0,
			lines: [`size: production +1 -0, tests +0 -0, docs +0 -0, other +0 -0 (base ${built.base})`],
		});
	}).pipe(Effect.runPromise));

test("diff-size reads .gitattributes from the head it names, not from the checkout", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			yield* git("checkout", "-q", "-b", "marked", "main");
			yield* commitFiles({
				".gitattributes":
					"gen.ts linguist-generated\nprompts/*.md -linguist-documentation\nsrc/made.ts linguist-generated\n",
				"src/made.ts": "m\nm\n",
			});
			yield* git("checkout", "-q", "work");
			const main = yield* Effect.map(git("rev-parse", "--short=7", "main"), Str.trim);

			const got = yield* diffSize(repo, ["main", "marked"]);

			expect(got).toEqual({
				code: 0,
				lines: [`size: production +1 -0, tests +0 -0, docs +0 -0, other +2 -0 (base ${main})`],
			});
		}),
	));

test.each([
	{ name: "an unknown base", cwd: repo, args: ["nope"] },
	{ name: "a folder outside a git repository", cwd: scratch, args: [] },
])("diff-size in $name prints one line on what is wrong and fails", ({ cwd, args }) =>
	Effect.gen(function* () {
		const { code, lines } = yield* diffSize(cwd, args);

		expect({ failed: code !== 0, lines: lines.length }).toEqual({ failed: true, lines: 1 });
	}).pipe(Effect.runPromise),
);
