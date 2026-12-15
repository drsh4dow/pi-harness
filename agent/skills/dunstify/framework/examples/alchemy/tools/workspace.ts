import { globSync } from "node:fs";
import { join } from "node:path/posix";
import { workspace } from "./verify-workspace.ts";

const files = (cwd: string): string[] => {
	const entries = globSync(["*", ".*"], { cwd, withFileTypes: true, exclude: ["node_modules", ".nx", ".git"] });
	return entries.flatMap((entry) => {
		const path = join(cwd, entry.name);
		return entry.isDirectory() ? files(path) : [path];
	});
};

const name = "dunst-alchemy";
const contract = {
	name,
	manifests: ["package.json", "nx.json"],
	projects: {
		[name]: {
			root: ".",
			targets: {
				gates: { command: "tsc && depcruise packages alchemy.run.ts --output-type err-long" },
				check: { command: "bun test ./packages ./test", after: ["gates"] },
			},
		},
	},
};

await workspace(contract, files("."));
