import { readFile, stat } from "node:fs/promises";
import { equal } from "node:assert/strict";
import { parseJson } from "nx/src/utils/json.js";
import { workspace } from "./verify-workspace.ts";

const gates = [
	"sh tools/width.sh size-limits.txt src",
	"sh tools/file-size.sh size-limits.txt",
	"sh tools/expiry.sh size-limits.txt oxlint.config.ts",
	"sh tools/markdown.sh markdown-paths.txt",
	"oxfmt --check",
	"bun tools/registry.ts --check",
];

const budget = await stat("budget.txt", { throwIfNoEntry: false });

if (budget) {
	gates.push("bun tools/budget.ts");
} else {
	gates.push(
		"ast-grep scan --rule rules/no-comments.yml src",
		"ast-grep scan --rule rules/no-import-meta-env.yml src",
		"depcruise src --output-type err-long",
		"oxlint",
	);
}

const manifest = await readFile("package.json", "utf8");
const { scripts } = parseJson<{ scripts: Record<string, string> }>(manifest);

equal(scripts["native-gates"], gates.join(" && "), "Unexpected native-gates script");

await workspace({
	manifests: ["package.json", "nx.json"],
	name: "app",
	projects: {
		app: {
			root: ".",
			targets: {
				check: { after: ["gates"], command: "bun test" },
				gates: { command: "bun run native-gates" },
			},
		},
	},
});
