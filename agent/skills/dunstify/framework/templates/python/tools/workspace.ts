import { deepStrictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { workspace } from "./verify-workspace.ts";

const raw = [
	"uv run ast-grep scan --rule rules/no-comments.yml src tests tools",
	"uv run ruff check .",
	"uv run lint-imports",
	"uv run vulture src --min-confidence 100",
	"uv run basedpyright"
];
const budget = ["uv run python tools/budget.py"];
const expected = [
	"sh tools/width.sh size-limits.txt src",
	"sh tools/file-size.sh size-limits.txt",
	"sh tools/expiry.sh size-limits.txt pyproject.toml",
	"sh tools/markdown.sh markdown-paths.txt",
	"find src -name __pycache__ -prune -o \\( -path '*/features/*/*' -o -path '*/client/*/*' -o -path '*/primitives/*/*' \\) \\( -type d -o -name '*.py' \\) ! -name '_*' -print | awk '{ print $$0 \" is importable past its edge file. Rename it with a leading underscore.\" } END { exit NR > 0 }'",
	"uv run ruff format --check .",
	"uv run python tools/registry.py --check",
	...(existsSync("budget.txt") ? budget : raw),
];
const block = readFileSync("Makefile", "utf8").split("\nnative-gates:\n")[1]?.split("\n\n")[0];
const commands = block?.trim().split("\n").map((line) => line.trim());
deepStrictEqual(commands, expected, "Restore the native gates in Makefile or review the change in tools/workspace.ts.");

await workspace({
	name: "app",
	manifests: ["nx.json", "package.json", "pyproject.toml"],
	projects: {
		app: {
			root: ".",
			targets: {
				gates: { command: "make native-gates" },
				check: { command: "uv run pytest -q", after: ["gates"] },
			},
		},
	},
});
