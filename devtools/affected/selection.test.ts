import { expect, test } from "bun:test";

import { type Selection, selectionOf } from "./selection.ts";

const graph = new Map([
	["src/primitives/leaf.ts", []],
	["src/features/a/mid.ts", ["src/primitives/leaf.ts"]],
	["src/features/a/mid.test.ts", ["src/features/a/mid.ts"]],
	["src/features/a/top.test.ts", ["src/features/a/mid.ts"]],
	["src/features/b/other.ts", []],
	["src/features/b/other.test.ts", ["src/features/b/other.ts"]],
	["src/features/c/x.ts", ["src/features/c/y.ts"]],
	["src/features/c/y.ts", ["src/features/c/x.ts"]],
	["src/features/c/x.test.ts", ["src/features/c/x.ts"]],
	["agent/extensions/b/index.ts", ["src/features/b/other.ts"]],
	["src/features/b/flow.scenario.ts", ["src/features/b/other.ts"]],
]);

test.each<{ readonly name: string; readonly changed: ReadonlyArray<string>; readonly expected: Selection }>([
	{
		name: "a changed leaf selects the tests that reach it through other modules, and no other test",
		changed: ["src/primitives/leaf.ts"],
		expected: { kind: "tests", tests: ["src/features/a/mid.test.ts", "src/features/a/top.test.ts"] },
	},
	{
		name: "a changed test selects itself",
		changed: ["src/features/b/other.test.ts"],
		expected: { kind: "tests", tests: ["src/features/b/other.test.ts"] },
	},
	{
		name: "a deleted test selects nothing",
		changed: ["src/features/d/gone.test.ts"],
		expected: { kind: "none" },
	},
	{
		name: "a module in an import cycle selects the tests past the cycle",
		changed: ["src/features/c/y.ts"],
		expected: { kind: "tests", tests: ["src/features/c/x.test.ts"] },
	},
	{
		name: "a doc and a CI change select nothing",
		changed: ["docs/adr/0001-x.md", ".github/workflows/check.yml", "README.md"],
		expected: { kind: "none" },
	},
	{
		name: "a doc beside a module selects only the module's tests",
		changed: ["docs/adr/0001-x.md", "src/features/b/other.ts"],
		expected: { kind: "tests", tests: ["src/features/b/other.test.ts"] },
	},
	{
		name: "a scenario no test reaches selects nothing",
		changed: ["src/features/b/flow.scenario.ts"],
		expected: { kind: "none" },
	},
	{
		name: "no change selects nothing",
		changed: [],
		expected: { kind: "none" },
	},
])("$name", ({ changed, expected }) => {
	expect(selectionOf({ graph, changed })).toEqual(expected);
});

test.each([
	{
		name: "a shared config beside a module selects all core tests",
		changed: ["src/primitives/leaf.ts", "package.json"],
		named: "package.json",
	},
	{ name: "the test runner script selects all core tests", changed: ["devtools/test.sh"], named: "devtools/test.sh" },
	{
		name: "a prompt file a core test reads selects all core tests",
		changed: ["agent/skills/tdd/SKILL.md"],
		named: "agent/skills/tdd/SKILL.md",
	},
	{
		name: "the agent docs a core test reads select all core tests",
		changed: ["docs/agents/notes.md"],
		named: "docs/agents/notes.md",
	},
	{
		name: "a module no test reaches selects all core tests, since a test may load it by path",
		changed: ["agent/extensions/b/index.ts"],
		named: "agent/extensions/b/index.ts",
	},
])("$name, and says which file made it", ({ changed, named }) => {
	const selection = selectionOf({ graph, changed });

	expect(selection.kind).toBe("all");
	expect(selection.kind === "all" ? selection.reason : "").toContain(named);
});
