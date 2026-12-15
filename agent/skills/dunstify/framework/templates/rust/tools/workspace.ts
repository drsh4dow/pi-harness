import { deepStrictEqual } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { workspace } from "./verify-workspace.ts";

const raw = [
	"ast-grep scan --rule boundaries.yml src xtask",
	"ast-grep scan --rule no-comments.yml src xtask",
	"cargo clippy --workspace --all-targets -- -D warnings",
];
const budget = ["cargo run --quiet --package xtask --bin budget"];
const expected = [
	"sh tools/width.sh size-limits.txt src xtask/src",
	"sh tools/file-size.sh size-limits.txt",
	"sh tools/expiry.sh size-limits.txt boundaries.yml",
	"sh tools/markdown.sh markdown-paths.txt",
	"cargo fmt --all --check",
	"cargo machete",
	"cargo deny --offline check",
	"cargo run --quiet --package xtask --bin registry -- --check",
	...(existsSync("budget.txt") ? budget : raw),
];
const block = readFileSync("justfile", "utf8").split("\nnative-gates:\n")[1]?.split("\n\n")[0];
const commands = block?.trim().split("\n").map((line) => line.trim());
deepStrictEqual(commands, expected, "Restore the native gates in justfile or review the change in tools/workspace.ts.");

await workspace({
	name: "app",
	manifests: ["nx.json", "package.json", "Cargo.toml", "xtask/Cargo.toml", "gates/fixtures/Cargo.toml",
		...["bans", "boundaries", "format", "tests", "types"].map((name) => `gates/fixtures/${name}/Cargo.toml`)],
	projects: {
		app: {
			root: ".",
			targets: {
				gates: { command: "just native-gates" },
				check: { command: "cargo test --workspace", after: ["gates"] },
			},
		},
	},
});
