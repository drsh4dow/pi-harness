import { stat } from "node:fs/promises";
import { workspace } from "./verify-workspace.ts";

const budget = await stat("budget.txt", { throwIfNoEntry: false });
const analysis = ["bun tools/registry.ts --check"];

if (budget) {
	analysis.push("bun tools/budget.ts");
} else {
	analysis.push(
		"ast-grep scan --rule rules/no-comments.yml src",
		"ast-grep scan --rule rules/no-import-meta-env.yml src",
		"depcruise src --output-type err-long",
		"oxlint",
	);
}

await workspace({
	coverage: [/^src\/.+\.test\.tsx?$/u, /^src\/(?!.*\.test\.).+\.tsx?$/u],
	language: "typescript",
	manifests: ["package.json", "turbo.json"],
	prepare: "tools/prepare.sh",
	projects: {
		"//": {
			root: ".",
			tasks: {
				boundaries: { command: "depcruise src --output-type err-long", phase: "gate", when: "raw" },
				comments: {
					command: "ast-grep scan --rule rules/no-comments.yml src",
					phase: "gate",
					when: "raw",
				},
				"env-access": {
					command: "ast-grep scan --rule rules/no-import-meta-env.yml src",
					phase: "gate",
					when: "raw",
				},
				expiry: { command: "sh tools/expiry.sh size-limits.txt oxlint.config.ts", phase: "gate" },
				"file-size": { command: "sh tools/file-size.sh size-limits.txt", phase: "gate" },
				format: {
					cache: {
						env: ["DUNST_CACHE_EPOCH", "DUNST_TOOLCHAIN"],
						inputs: ["$TURBO_DEFAULT$", "!**/*.txt"],
						outputs: [],
					},
					command: "oxfmt --check",
					phase: "gate",
				},
				lint: { command: "sh tools/discovery.sh oxlint", phase: "gate", when: "raw" },
				markdown: { command: "sh tools/markdown.sh markdown-paths.txt", phase: "gate" },
				"native-analysis": { command: analysis.join(" && "), phase: "gate", when: "baseline" },
				"native-edit": {
					after: [
						"//#width",
						"//#file-size",
						"//#expiry",
						"//#markdown",
						"//#format",
						"//#native-analysis",
						"//#registry",
						"//#comments",
						"//#env-access",
						"//#boundaries",
						"//#lint",
					],
					command: "bun test ./src",
					phase: "edit",
					roots: ["src"],
				},
				"native-test": {
					after: [
						"//#width",
						"//#file-size",
						"//#expiry",
						"//#markdown",
						"//#format",
						"//#native-analysis",
						"//#registry",
						"//#comments",
						"//#env-access",
						"//#boundaries",
						"//#lint",
					],
					command: "bun test --max-concurrency=2",
					phase: "test",
				},
				registry: { command: "bun tools/registry.ts --check", phase: "gate", when: "raw" },
				width: { command: "sh tools/width.sh size-limits.txt src", phase: "gate" },
			},
		},
	},
	required: [
		"tools/gates.test.ts",
		"rules/no-comments.yml",
		"rules/no-import-meta-env.yml",
		"src/registry.ts",
	],
	tools: ["oxfmt"],
});
