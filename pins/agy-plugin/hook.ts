// Runs agent/bin/agy-hook on one payload file, with @DIR@ in it replaced by the pin's folder.
// The hook gets only the pin's env plus the given NAME=value pairs, so no HC_* or PI_OWNED_WORK_*
// variable of the shell that runs the pin reaches it. Prints the hook's stdout with the repo path as <repo>.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repo = resolve(import.meta.dirname, "../..");

const kept = [
	"PATH",
	"HOME",
	"XDG_CONFIG_HOME",
	"XDG_CACHE_HOME",
	"XDG_STATE_HOME",
	"XDG_RUNTIME_DIR",
	"TMPDIR",
	"PI_CODING_AGENT_DIR",
	"GIT_CONFIG_NOSYSTEM",
	"BUN_RUNTIME_TRANSPILER_CACHE_PATH",
	"LC_ALL",
];

const pairOf = (pair: string) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];

export const hookEnv = (pairs: ReadonlyArray<string>): Record<string, string> => ({
	...Object.fromEntries(kept.flatMap((name) => Object.entries({ [name]: process.env[name] ?? "" }))),
	...Object.fromEntries(pairs.map(pairOf)),
});

export const payloadOf = ({ dir, name }: { readonly dir: string; readonly name: string }) =>
	readFileSync(`${import.meta.dirname}/${name}`, "utf8").replaceAll("@DIR@", dir);

export const withoutRepo = (text: string) => text.replaceAll(repo, "<repo>");

export const runHook = async ({ stdin, env }: { readonly stdin: string; readonly env: Record<string, string> }) => {
	const run = Bun.spawn([`${repo}/agent/bin/agy-hook`], { stdin: new Blob([stdin]), env, stdout: "pipe" });
	const [code, stdout] = await Promise.all([run.exited, new Response(run.stdout).text()]);

	return { code, stdout };
};

if (import.meta.main) {
	const [dir = "", name = "", ...pairs] = Bun.argv.slice(2);
	const { code, stdout } = await runHook({ stdin: payloadOf({ dir, name }), env: hookEnv(pairs) });

	process.stdout.write(withoutRepo(stdout));
	process.exitCode = code;
}
