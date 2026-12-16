import { expect, test } from "bun:test";

import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { rejects, repo, run } from "./scratch.fixture.ts";

const scratch = scratchFolder("gate-scripts-test");

const folderRule =
	"Apply the folder rule: make it a folder named for its concept, put what callers use in its edge file, and place each part by the placement order.";

const gitRepo = (gate: string): Effect.Effect<string> =>
	Effect.as(
		Effect.promise(() => Bun.$`mkdir -p ${scratch}/${gate} && git init -q ${scratch}/${gate}`),
		`${scratch}/${gate}`,
	);

const fixtureRepo = (fixture: string, gate: string): Effect.Effect<string> =>
	Effect.tap(gitRepo(gate), (dir) =>
		Effect.promise(() => Bun.$`cp -r ${import.meta.dirname}/fixtures/${fixture}/. ${dir}`),
	);

const repoWith = (gate: string, files: Readonly<Record<string, string>>): Effect.Effect<string> =>
	Effect.tap(gitRepo(gate), (dir) =>
		Effect.forEach(Rec.toEntries(files), ([file, text]) => Effect.promise(() => Bun.write(`${dir}/${file}`, text))),
	);

const daysOut = (days: number) =>
	Effect.map(DateTime.now, (now) => now.pipe(DateTime.add({ days }), DateTime.formatIsoDateUtc));

test("the file size gate rejects a file over the cap of 5000 tokens and names the folder rule", () =>
	rejects({
		setup: repoWith("file-size-cap", { "size-limits.txt": "", "src/big.ts": Str.repeat(20_001)("x") }),
		command: ["sh", `${repo}/devtools/file-size.sh`, "size-limits.txt"],
		messages: [`src/big.ts is 5001 tokens, over the cap of 5000. ${folderRule}`],
	}));

test("the file size gate rejects a baselined file that grew past its count", () =>
	rejects({
		setup: fixtureRepo("file-size", "file-size-baseline"),
		command: ["sh", `${repo}/devtools/file-size.sh`, "size-limits.txt"],
		messages: [`src/grown.ts is 3 tokens, over the cap of 2. ${folderRule}`],
	}));

test("the expiry gate rejects an exception past its date", () =>
	rejects({
		setup: fixtureRepo("expiry", "expiry-past"),
		command: ["sh", `${repo}/devtools/expiry.sh`, "size-limits.txt"],
		messages: [
			"size-limits.txt:1 expired on 2000-01-31. Fix the cause and delete the exception, or renew it with the user's approval as an architecture change.",
		],
	}));

test("the expiry gate rejects an exception dated more than 90 days out", () =>
	rejects({
		setup: Effect.flatMap(daysOut(120), (date) =>
			repoWith("expiry-far", { "size-limits.txt": `src/a.ts 6000 one parser until ${date}\n` }),
		),
		command: ["sh", `${repo}/devtools/expiry.sh`, "size-limits.txt"],
		messages: ["size-limits.txt:1 runs until", "An exception lasts at most 90 days"],
	}));

test("the markdown gate rejects a markdown file outside markdown-paths.txt", () =>
	rejects({
		setup: repoWith("markdown", {
			"markdown-paths.txt": "README.md\n",
			"README.md": "# Listed\n",
			"docs/stray.md": "# Stray\n",
		}),
		command: ["sh", `${repo}/devtools/markdown.sh`, "markdown-paths.txt"],
		messages: [
			"docs/stray.md is markdown outside markdown-paths.txt. Say it in a name, a type, an assertion, a test or a commit message, or list the path in markdown-paths.txt as an architecture change.",
		],
	}));

test("the markdown gate fails if it cannot create the listing", () =>
	rejects({
		setup: repoWith("markdown-temp", { "markdown-paths.txt": "", "stray.md": "# Stray\n" }),
		command: ["env", "TMPDIR=missing-dir", "sh", `${repo}/devtools/markdown.sh`, "markdown-paths.txt"],
		messages: ["missing-dir"],
	}));

test("the markdown gate fails if Git cannot list files", () =>
	rejects({
		setup: repoWith("markdown-index", { "markdown-paths.txt": "", ".git/index": "invalid" }),
		command: ["sh", `${repo}/devtools/markdown.sh`, "markdown-paths.txt"],
		messages: ["index"],
	}));

const casesCopy: Effect.Effect<string> = Effect.gen(function* () {
	const dir = `${scratch}/registry`;

	yield* Effect.promise(
		() => Bun.$`mkdir -p ${dir}/devtools/cases && cp -r ${repo}/devtools/cases/cases ${dir}/devtools/cases/`,
	);
	yield* Effect.promise(
		() => Bun.$`cp ${repo}/.oxfmtrc.json ${dir}/ && ln -s ${repo}/node_modules ${dir}/node_modules`,
	);

	return dir;
});

test("the registry check passes on a copy of the cases and rejects one with a case file the registry misses", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* casesCopy;
			const clean = yield* run({ cwd: dir, command: ["bun", `${repo}/devtools/gates/registry.ts`, "--check"] });

			expect([clean.code, clean.output]).toEqual([0, ""]);

			yield* Effect.promise(() => Bun.$`cp -r ${import.meta.dirname}/fixtures/registry/. ${dir}`);

			const drifted = yield* run({ cwd: dir, command: ["bun", `${repo}/devtools/gates/registry.ts`, "--check"] });

			expect(drifted.code).toBe(1);
			expect(drifted.output).toContain(
				"devtools/cases/cases/index.ts differs from the reserved files devtools/cases/cases/<name>.ts. Add or remove a case file that exports a const named for the file, then run bun devtools/gates/registry.ts.",
			);
		}),
	));
