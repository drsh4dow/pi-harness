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
	"just native-analysis",
];
const native = readFileSync("justfile", "utf8");
const recipe = (name: string) =>
	native
		.split("\n" + name + ":\n")[1]
		?.split("\n\n")[0]
		?.trim()
		.split("\n")
		.map((line) => line.trim());
const restore = "Restore the native gates in justfile or review the change in tools/workspace.ts.";
deepStrictEqual(recipe("native-gates"), expected, restore);
deepStrictEqual(recipe("native-analysis"), existsSync("budget.txt") ? budget : raw, restore);
const ids = ["width", "file-size", "expiry", "markdown", "format", "machete", "advisories", "registry", "analysis"];
const rawIds = ["boundaries", "comments", "clippy"];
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
				command: id === "format" ? "sh tools/discovery.sh rust-format" : command,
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
	tools: ["cargo", "rustc", "rustfmt"],
	language: "rust",
	manifests: [
		"turbo.json",
		"package.json",
		"Cargo.toml",
		"xtask/Cargo.toml",
		"gates/fixtures/Cargo.toml",
		...["bans", "boundaries", "format", "tests", "types"].map((name) => `gates/fixtures/${name}/Cargo.toml`),
	],
	required: [
		"xtask/tests/gates/main.rs",
		"xtask/tests/gates/cases.rs",
		"src/main.rs",
		"boundaries.yml",
		"no-comments.yml",
		"gates/fixtures/tests/src/tests.rs",
		...["bans", "boundaries", "format", "types"].map((name) => `gates/fixtures/${name}/src/main.rs`),
	],
	coverage: [/^src\/.+\.rs$/u, /^xtask\/tests\/gates\/.+\.rs$/u],
	projects: {
		"//": {
			root: ".",
			tasks: {
				...tasks,
				...individual,
				"native-edit": {
					after,
					command: "cargo test --workspace --exclude xtask",
					phase: "edit",
					roots: ["src"],
				},
				"native-test": { phase: "test", command: "cargo test --workspace", after },
			},
		},
	},
});
