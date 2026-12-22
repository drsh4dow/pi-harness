import { deepStrictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { workspace } from "./verify-workspace.ts";

const raw = [
	"uv run ast-grep scan --rule rules/no-comments.yml src tests tools",
	"uv run ruff check .",
	"uv run lint-imports",
	"uv run vulture src --min-confidence 100",
	"uv run basedpyright",
];
const budget = ["uv run python tools/budget.py"];
const expected = [
	"sh tools/width.sh size-limits.txt src",
	"sh tools/file-size.sh size-limits.txt",
	"sh tools/expiry.sh size-limits.txt pyproject.toml",
	"sh tools/markdown.sh markdown-paths.txt",
	"found=$$(find src -name __pycache__ -prune -o \\( -path '*/features/*/*' -o -path '*/client/*/*' -o -path '*/primitives/*/*' \\) \\( -type d -o -name '*.py' \\) ! -name '_*' -print) || exit 1; [ -z \"$$found\" ] || printf '%s\\n' \"$$found\" | awk '{ print $$0 \" is importable past its edge file. Rename it with a leading underscore.\" } END { exit NR > 0 }'",
	"uv run ruff format --check .",
	"uv run python tools/registry.py --check",
	"$(MAKE) native-analysis",
];
const native = readFileSync("Makefile", "utf8");
const recipe = (name: string) =>
	native
		.split("\n" + name + ":\n")[1]
		?.split("\n\n")[0]
		?.trim()
		.split("\n")
		.map((line) => line.trim());
const restore = "Restore the native gates in Makefile or review the change in tools/workspace.ts.";
deepStrictEqual(recipe("native-gates"), expected, restore);
deepStrictEqual(recipe("native-analysis"), existsSync("budget.txt") ? budget : raw, restore);
const ids = ["width", "file-size", "expiry", "markdown", "naming", "format", "registry", "analysis"];
const rawIds = ["comments", "lint", "boundaries", "unused", "typecheck"];
const after = [...ids, ...rawIds].map((id) => "//#" + id);
const individual = Object.fromEntries(
	rawIds.map((id, index) => {
		const command = raw[index];
		if (!command) throw new Error("Missing raw gate: " + id);
		return [id, { phase: "gate" as const, command, when: "raw" as const }];
	}),
);
const tasks = Object.fromEntries(
	ids.map((id, index) => {
		const command = expected[index];
		if (!command) throw new Error("Missing native gate: " + id);
		return [
			id,
			{
				phase: "gate" as const,
				...(id === "analysis" ? { when: "baseline" as const } : {}),
				command: command.replaceAll("$$", () => "$").replace("$(MAKE)", "make"),
				...(id === "format"
					? {
							cache: {
								inputs: ["$TURBO_DEFAULT$", "!**/*.txt"],
								outputs: [],
								env: ["DUNST_CACHE_EPOCH", "DUNST_TOOLCHAIN"],
							},
						}
					: {}),
			},
		];
	}),
);
await workspace({
	prepare: "tools/prepare.sh",
	tools: ["uv", ".venv/bin/python", ".venv/bin/ruff"],
	language: "python",
	manifests: ["turbo.json", "package.json", "pyproject.toml"],
	required: [
		"tests/test_gates.py",
		"gate_fixtures/test_failing.py",
		"gate_fixtures/lint.py",
		"gate_fixtures/format.py",
		"gate_fixtures/types.py",
		"src/app/registry.py",
	],
	coverage: [/^src\/app\/.+\.py$/u, /^tests\/(?!test_gates\.py$).*test_.*\.py$/u],
	projects: {
		"//": {
			root: ".",
			tasks: {
				...tasks,
				...individual,
				"native-edit": {
					after,
					command: "uv run pytest -q --ignore=tests/test_gates.py",
					phase: "edit",
					roots: ["src"],
				},
				"native-test": { phase: "test", command: "uv run pytest -q", after },
			},
		},
	},
});
