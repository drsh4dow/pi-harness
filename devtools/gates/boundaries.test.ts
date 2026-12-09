import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { bin, copyOf, repo, run, scratchFor } from "./scratch.fixture.ts";

const scratch = scratchFor("boundaries-test");

const placement = "by the placement order in CODING_STANDARDS.md.";
const srcRows = `src/ holds features/, client/ and primitives/. Place this folder ${placement}`;

const srcRootFiles = `Directly in src/ sit only tests, since entry files live in agent/. Place this file in a feature, a client or primitives/ ${placement}`;

const entryFiles =
	"agent/extensions/ holds only <name>/index.ts, and agent/bin/ only <name>.ts and its tests. Put the logic in src/features/<name>/.";

const devtoolsRootFiles =
	"devtools/ holds only devtools/<name>/ folders and tests. Move this file into the devtools/<name>/ folder of its concept, behind its index.ts.";

interface Breach {
	readonly rule: string;
	readonly roots: ReadonlyArray<string>;
	readonly violation: string;
	readonly message: string;
}

const breaches: ReadonlyArray<Breach> = [
	{
		rule: "no-circular",
		roots: ["src"],
		violation: "src/features/loop/a.ts → src/features/loop/b.ts → src/features/loop/a.ts",
		message: `This import closes a cycle. Move what both sides need into the module both may import, ${placement}`,
	},
	{
		rule: "folders-by-row",
		roots: ["src"],
		violation: "src/features/sample/index.ts → src/helpers/index.ts",
		message: srcRows,
	},
	{
		rule: "folders-by-row-importer",
		roots: ["src"],
		violation: "src/helpers/index.ts → src/primitives/text.ts",
		message: srcRows,
	},
	{ rule: "folders-by-row-orphan", roots: ["src"], violation: "src/helpers/index.ts", message: srcRows },
	{ rule: "root-files", roots: ["src"], violation: "src/main.ts → src/primitives/text.ts", message: srcRootFiles },
	{ rule: "root-files-orphan", roots: ["src"], violation: "src/main.ts", message: srcRootFiles },
	{
		rule: "root-imports",
		roots: ["src"],
		violation: "src/main.ts → src/other.ts",
		message: `A file directly in src/ imports only the edge files of features, client/ and primitives/. Move what it imports into a feature, a client or primitives/ ${placement}`,
	},
	{
		rule: "entry-files",
		roots: ["agent/extensions", "src"],
		violation: "agent/extensions/sample/helper.ts → src/features/sample/index.ts",
		message: entryFiles,
	},
	{ rule: "entry-files-orphan", roots: ["agent/bin"], violation: "agent/bin/sub/tool.ts", message: entryFiles },
	{
		rule: "devtools-root-files",
		roots: ["devtools", "src"],
		violation: "devtools/shared.ts → src/primitives/text.ts",
		message: devtoolsRootFiles,
	},
	{
		rule: "devtools-root-files-orphan",
		roots: ["devtools"],
		violation: "devtools/lonely.ts",
		message: devtoolsRootFiles,
	},
];

const cruise = (cwd: string, roots: ReadonlyArray<string>) =>
	Effect.map(
		run({
			cwd,
			command: [
				`${bin}/depcruise`,
				...roots,
				"--config",
				`${repo}/.dependency-cruiser.json`,
				"--output-type",
				"err-long",
			],
		}),
		({ code, output }) => ({ code, output: Str.replaceAll(/\s+/gu, " ")(output) }),
	);

for (const { rule, roots, violation, message } of breaches) {
	test.concurrent(`the boundary gate rejects a breach of ${rule} and names its fix`, () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const dir = yield* copyOf({ fixture: `layout/${rule}`, dir: `${scratch}/${rule}` });
				const { code, output } = yield* cruise(dir, roots);

				expect(code).not.toBe(0);
				expect(output).toContain(`error ${rule}: ${violation}`);
				expect(output).toContain(message);
			}),
		));
}
