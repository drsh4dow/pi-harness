import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

import { repo, run } from "#devtools/gates/scratch.fixture.ts";
import { scratchFolder } from "#devtools/testing/index.ts";

const scratch = scratchFolder("budget-test");
const budget = ["bun", "devtools/gates/budget/index.ts"];
const markdownGate = [...budget, "sh", "devtools/markdown.sh", "markdown-paths.txt"];
const lintGate = [...budget, "oxlint", "src"];

const recordHint =
	"Counts fell below the baseline. Run bun devtools/gates/budget/index.ts record and commit what it writes.";

const manifest = `{
	"type": "module",
	"scripts": {
		"lint": "bun devtools/gates/budget/index.ts oxlint src",
		"markdown": "bun devtools/gates/budget/index.ts sh devtools/markdown.sh markdown-paths.txt",
		"test": "bun test"
	},
	"checkInputs": { "lint": ["src", "oxlint-suppressions.json", "budget.txt", "devtools/gates/budget"] }
}
`;

const comparisons = (count: number) =>
	Arr.join(
		Arr.makeBy(
			count,
			(index) => `export const same${String(index)} = (left: number, right: number) => left == right;\n`,
		),
		"",
	);

const suppressed = (count: number) => `{ "src/a.ts": { "eqeqeq": { "count": ${String(count)} } } }\n`;

const base = {
	"package.json": manifest,
	".oxlintrc.json": '{ "rules": { "eqeqeq": "error" } }\n',
	"markdown-paths.txt": "README.md\n",
	"README.md": "# Fixture\n",
	"docs/a.md": "# Counted\n",
	"src/a.ts": comparisons(2),
	"oxlint-suppressions.json": suppressed(2),
	"budget.txt": "docs/a.md markdown/outside 1\n",
};

const fixtureRepo = (name: string, files: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const dir = `${scratch}/${name}`;

		yield* Effect.promise(
			() =>
				Bun.$`mkdir -p ${dir}/devtools/gates && git init -q ${dir} && cp -r ${repo}/devtools/gates/budget ${dir}/devtools/gates/ && cp ${repo}/devtools/markdown.sh ${dir}/devtools/ && ln -s ${repo}/node_modules ${dir}/node_modules`,
		);
		yield* Effect.forEach(Rec.toEntries({ ...base, ...files }), ([file, text]) =>
			Effect.promise(() => Bun.write(`${dir}/${file}`, text)),
		);

		return dir;
	});

const textIn = (dir: string, file: string) => Effect.promise(() => Bun.file(`${dir}/${file}`).text());

const jsonIn = (dir: string, file: string) =>
	Effect.flatMap(textIn(dir, file), (text) =>
		Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(text)),
	);

const existsIn = (dir: string, file: string) => Effect.promise(() => Bun.file(`${dir}/${file}`).exists());

const codeOf = (dir: string, command: ReadonlyArray<string>) =>
	Effect.map(run({ cwd: dir, command }), ({ code }) => code);

test.concurrent("a count above its baseline fails the gate and names the file and rule", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("above", { "docs/b.md": "# New\n" });
			const { code, output } = yield* run({ cwd: dir, command: markdownGate });

			expect(code).toBe(1);
			expect(output).toContain("docs/b.md markdown/outside: 1 found, budget.txt allows 0.");
			expect(output).toContain("Fix each new violation above.");
		}),
	));

test.concurrent("a count below its baseline fails the gate until record writes the lower count", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("below", {
				"budget.txt": "docs/a.md markdown/outside 1\ndocs/gone.md markdown/outside 1\n",
			});

			const fell = yield* run({ cwd: dir, command: markdownGate });

			expect(fell.code).toBe(1);
			expect(fell.output).toContain("docs/gone.md markdown/outside: 0 found, budget.txt allows 1.");
			expect(fell.output).toContain(recordHint);

			const recorded = yield* codeOf(dir, [...budget, "record"]);
			const written = yield* textIn(dir, "budget.txt");
			const after = yield* codeOf(dir, markdownGate);

			expect({ recorded, written, after }).toEqual({ recorded: 0, written: base["budget.txt"], after: 0 });
		}),
	));

test.concurrent("a stale oxlint suppression fails the lint gate until record prunes it", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("stale", { "oxlint-suppressions.json": suppressed(3) });
			const fell = yield* run({ cwd: dir, command: lintGate });

			expect(fell.code).toBe(1);
			expect(fell.output).toContain("oxlint-suppressions.json counts more than oxlint finds.");
			expect(fell.output).toContain(recordHint);

			const recorded = yield* codeOf(dir, [...budget, "record"]);
			const written = yield* jsonIn(dir, "oxlint-suppressions.json");
			const after = yield* codeOf(dir, lintGate);

			expect({ recorded, written, after }).toEqual({
				recorded: 0,
				written: { "src/a.ts": { eqeqeq: { count: 2 } } },
				after: 0,
			});
		}),
	));

test.concurrent("a lint violation past its suppressed count fails the lint gate and names it", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("lint-above", { "src/a.ts": comparisons(3) });
			const { code, output } = yield* run({ cwd: dir, command: lintGate });

			expect(code).toBe(1);
			expect(output).toContain("src/a.ts:3:");
			expect(output).toContain("eqeqeq");
		}),
	));

test.concurrent("record writes nothing while a count is above its baseline", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("refused", {
				"docs/b.md": "# New\n",
				"oxlint-suppressions.json": suppressed(3),
			});

			const { code, output } = yield* run({ cwd: dir, command: [...budget, "record"] });
			const written = yield* textIn(dir, "budget.txt");
			const suppressions = yield* textIn(dir, "oxlint-suppressions.json");

			expect(code).toBe(1);
			expect(output).toContain("docs/b.md markdown/outside: 1 found, budget.txt allows 0.");
			expect({ written, suppressions }).toEqual({ written: base["budget.txt"], suppressions: suppressed(3) });
		}),
	));

test.concurrent("finish exits 1 while a count is left and changes nothing", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("left", {});
			const { code, output } = yield* run({ cwd: dir, command: [...budget, "finish"] });
			const written = yield* textIn(dir, "package.json");
			const kept = yield* existsIn(dir, "devtools/gates/budget/index.ts");

			expect(code).toBe(1);
			expect(output).toContain("docs/a.md markdown/outside: 1 left.");
			expect(output).toContain("oxlint-suppressions.json still holds 2 suppressions.");
			expect({ written, kept }).toEqual({ written: manifest, kept: true });
		}),
	));

const atZero = {
	"markdown-paths.txt": "README.md\ndocs/*\n",
	"src/a.ts": "export const same = (left: number, right: number) => left === right;\n",
	"oxlint-suppressions.json": "{}\n",
	"budget.txt": "",
};

test.concurrent("finish at zero deletes every baseline and the budget, and puts the raw calls back", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("zero", atZero);

			const code = yield* codeOf(dir, [...budget, "finish"]);
			const written = yield* jsonIn(dir, "package.json");

			const left = yield* Effect.filter(
				["budget.txt", "oxlint-suppressions.json", "devtools/gates/budget/index.ts"],
				(file) => existsIn(dir, file),
			);

			expect({ code, written, left }).toEqual({
				code: 0,
				written: {
					type: "module",
					scripts: {
						lint: "oxlint src",
						markdown: "sh devtools/markdown.sh markdown-paths.txt",
						test: "bun test",
					},
					checkInputs: { lint: ["src"] },
				},
				left: [],
			});
		}),
	));

const rawManifest = `{
	"type": "module",
	"scripts": {
		"lint": "bun devtools/gates/budget/index.ts oxlint src",
		"markdown": "bun devtools/gates/budget/index.ts sh devtools/markdown.sh markdown-paths.txt",
		"sg": "ast-grep scan src",
		"boundaries": "depcruise src"
	},
	"devDependencies": { "@ast-grep/cli": "0.51.3", "@swc/core": "1.16.22", "dependency-cruiser": "18.9.0", "oxlint": "1.95.0" }
}
`;

const knipConfig = (budgetIgnores: string) => `{
	"entry": ["src/a.ts!"],
	"project": ["src/**/*.ts!"],
	"ignoreDependencies": [
		// dependency-cruiser loads it for "parser": "swc" in .dependency-cruiser.json
		"@swc/core",
${budgetIgnores}	],
}
`;

const budgetIgnores = `		// devtools/gates/budget/index.ts runs them until bun devtools/gates/budget/index.ts finish puts their raw calls back in package.json
		"@ast-grep/cli",
		"dependency-cruiser",
`;

test.concurrent("finish at zero drops the budget's tools from knip's ignoreDependencies, and knip passes", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* fixtureRepo("knip", {
				...atZero,
				"package.json": rawManifest,
				"knip.jsonc": knipConfig(budgetIgnores),
			});

			const finished = yield* codeOf(dir, [...budget, "finish"]);
			const written = yield* textIn(dir, "knip.jsonc");
			const knip = yield* run({ cwd: dir, command: ["node_modules/.bin/knip", "--no-progress"] });

			expect({ finished, written, knip }).toEqual({
				finished: 0,
				written: knipConfig(""),
				knip: { code: 0, stdout: "", output: "" },
			});
		}),
	));
