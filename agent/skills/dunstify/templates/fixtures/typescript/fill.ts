import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const placeholder = "<fill-[a-z-]+>";
const [repo, fillsPath] = process.argv.slice(2);
if (repo === undefined || fillsPath === undefined) {
	process.stderr.write("usage: bun fill.ts <repo> <fills.json>\n");
	process.exit(2);
}

const holding = (): string[] =>
	Bun.spawnSync(["git", "grep", "--untracked", "-l", "-E", placeholder], { cwd: repo }).stdout.toString().split("\n").filter((file) => file !== "");

const fills: Record<string, string> = JSON.parse(readFileSync(fillsPath, "utf8"));
const files = holding();
for (const file of files) {
	const text = Object.entries(fills).reduce((filled, [token, value]) => filled.replaceAll(token, value), readFileSync(join(repo, file), "utf8"));
	writeFileSync(join(repo, file), text);
}
Bun.spawnSync(["node_modules/.bin/oxfmt", ...files], { cwd: repo });
const left = holding();
if (left.length > 0) {
	process.stderr.write(`${fillsPath} leaves a placeholder in ${left.join(", ")}\n`);
	process.exit(1);
}
process.stdout.write(files.map((file) => `filled ${file}\n`).join(""));
