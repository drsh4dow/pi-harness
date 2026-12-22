import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const repoEnv = (): NodeJS.ProcessEnv => {
	const localVars = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).stdout.split("\n");
	const env = { ...process.env };
	for (const name of localVars) {
		delete env[name];
	}
	return env;
};

export const env = { ...repoEnv(), MISE_AUTO_INSTALL: "false", RUSTUP_AUTO_INSTALL: "0" };

export const git = (repo: string, args: string[]) => {
	const run = spawnSync("git", ["--literal-pathspecs", ...args], {
		cwd: repo,
		env,
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
	const noMatch = args[0] === "grep" && run.status === 1;
	if (run.error || (run.status !== 0 && !noMatch))
		throw new Error(`git ${args.join(" ")} failed in ${repo}: ${run.stderr}`);
	return run.stdout;
};

export const visibleFiles = (repo: string, roots: string[]) => {
	const listed = git(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...roots]).split(
		"\0",
	);
	const installed = relative(repo, join(import.meta.dir, "../../.."));
	const exclude = installed && !installed.startsWith("..") && frameworkVersion() !== null;
	return [...new Set(listed)]
		.filter((path) => path !== "" && !(exclude && path.startsWith(installed + "/")) && existsSync(join(repo, path)))
		.sort();
};

export const frameworkVersion = () => {
	const file = join(import.meta.dir, "../../VERSION");
	if (!existsSync(file)) return null;
	const hash = readFileSync(file, "utf8").trim();
	if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid framework VERSION");
	return hash;
};

export const revision = (repo: string) => ({
	commit: git(repo, ["rev-parse", "HEAD"]).trim(),
	clean: git(repo, ["status", "--porcelain", "--untracked-files=normal"]) === "",
});
