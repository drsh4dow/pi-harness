// Runs a root SessionStart through agent/bin/agy-hook, and agent/bin/agy-prompt in the same cwd and env.
// Prints the hook's answer with agy-prompt's stdout in it replaced by a placeholder, since the prompt's
// bytes belong to other modules, then how often that stdout appeared and agy-prompt's exit code.
import { resolve } from "node:path";

import { hookEnv, payloadOf, runHook, withoutRepo } from "./hook.ts";

const [dir = "", ...pairs] = Bun.argv.slice(2);
const env = hookEnv(pairs);
const { code, stdout } = await runHook({ stdin: payloadOf({ dir, name: "session-start.json" }), env });

const prompt = Bun.spawn([resolve(import.meta.dirname, "../../agent/bin/agy-prompt")], {
	cwd: `${dir}/work`,
	env,
	stdout: "pipe",
});

const promptStdout = await new Response(prompt.stdout).text();
const parts = promptStdout === "" ? [stdout] : stdout.split(JSON.stringify(promptStdout).slice(1, -1));

process.stdout.write(withoutRepo(parts.join("<agy-prompt stdout>")));
process.stdout.write(
	`agy-prompt stdout appears ${String(parts.length - 1)} time(s), agy-prompt exit ${String(await prompt.exited)}\n`,
);
process.exitCode = code;
