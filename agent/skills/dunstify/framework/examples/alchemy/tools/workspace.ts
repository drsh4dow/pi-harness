import { globSync } from "node:fs";
import { join } from "node:path/posix";
import { workspace } from "./verify-workspace.ts";

const files = (cwd: string): string[] => {
	const entries = globSync(["*", ".*"], {
		cwd,
		withFileTypes: true,
		exclude: ["node_modules", ".turbo", ".dunst", ".git"],
	});
	return entries.flatMap((entry) => {
		const path = join(cwd, entry.name);
		return entry.isDirectory() ? files(path) : [path];
	});
};

await workspace(
	{
		prepare: "tools/prepare.sh",
		tools: ["tsc"],
		language: "alchemy",
		manifests: ["package.json", "turbo.json"],
		required: [
			"test/Boundaries.test.ts",
			"packages/domain/Shop.test.ts",
			"packages/server/Shop.test.ts",
			"test/Browser.test.ts",
			"test/Reserve.test.ts",
		],
		coverage: [/^packages\/domain\/.+\.ts$/u, /^packages\/server\/.+\.ts$/u, /^packages\/web\/.+\.ts$/u],
		projects: {
			"//": {
				root: ".",
				tasks: {
					typecheck: {
						phase: "gate",
						command: "tsc",
						cache: {
							inputs: ["$TURBO_DEFAULT$", "!**/*.txt"],
							outputs: [],
							env: ["DUNST_CACHE_EPOCH", "DUNST_TOOLCHAIN"],
						},
					},
					boundaries: { phase: "gate", command: "depcruise packages alchemy.run.ts --output-type err-long" },
					"native-edit": {
						after: ["//#typecheck", "//#boundaries"],
						command: "bun test ./packages/web ./test/Browser.test.ts ./test/Reserve.test.ts",
						phase: "edit",
						roots: ["packages/web"],
					},
					"native-test": {
						phase: "test",
						command: "bun test ./packages ./test",
						after: ["//#typecheck", "//#boundaries"],
					},
				},
			},
		},
	},
	files("."),
);
