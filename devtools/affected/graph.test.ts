import { expect, test } from "bun:test";

import { graphOf } from "./graph.ts";

const sources = new Map([
	[
		"src/features/a/index.ts",
		'import * as Effect from "effect/Effect";\nimport { x } from "./x.ts";\nexport { y } from "../b/y.ts";\nimport { e } from "#src/primitives/e.ts";\nimport { d } from "#devtools/driver/index.ts";\nconst help = "see src/features/b/y.ts";\n',
	],
	["src/features/a/x.ts", ""],
	["src/features/b/y.ts", ""],
	["src/primitives/e.ts", ""],
	["devtools/driver/index.ts", ""],
	["devtools/driver/sessions/probe.ts", ""],
	["agent/extensions/a/index.ts", ""],
	["agent/bin/run.ts", ""],
	[
		"src/features/a/index.test.ts",
		`import { a } from "./index.ts";
const entry = \`\${import.meta.dirname}/../../../agent/extensions/a/index.ts\`;
const probe = path.replace(/world$/u, "/sessions/probe.ts");
const bin = \`\${root}/agent/bin/run\`;
const scratch = \`\${dir}/x.ts\`;
const gone = "src/features/a/gone.ts";
`,
	],
]);

test("a module's imports resolve relative paths and the #src and #devtools aliases, and leave packages out", () => {
	expect(graphOf(sources).get("src/features/a/index.ts")).toEqual([
		"src/features/a/x.ts",
		"src/features/b/y.ts",
		"src/primitives/e.ts",
		"devtools/driver/index.ts",
	]);
});

test("a test also uses each file it names by a path from its folder, from the repo root, or by a path's tail", () => {
	expect(graphOf(sources).get("src/features/a/index.test.ts")).toEqual([
		"src/features/a/index.ts",
		"agent/extensions/a/index.ts",
		"devtools/driver/sessions/probe.ts",
		"agent/bin/run.ts",
		"src/features/a/x.ts",
	]);
});
