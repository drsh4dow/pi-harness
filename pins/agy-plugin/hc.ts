// Runs one PostToolUse payload through agent/bin/agy-hook with HC_TERMINAL_ID=t1 and HC_TERMINAL_SOCKET at a
// fake hc on {dir}/hc.sock, which answers each request line the way hc answers terminal.label. After the call,
// writes the request lines to {dir}/hc-requests, sorted, since the hook sends its labels concurrently.
import { writeFileSync } from "node:fs";

import { hookEnv, payloadOf, runHook, withoutRepo } from "./hook.ts";

const [dir = "", name = "", ...pairs] = Bun.argv.slice(2);
const socket = `${dir}/hc.sock`;
const requests: Array<string> = [];

const server = Bun.listen({
	unix: socket,
	socket: {
		data: (client, chunk) => {
			requests.push(
				...chunk
					.toString()
					.split("\n")
					.filter((line) => line !== ""),
			);
			client.write('{"result":{"address":"t1"}}\n');
		},
	},
});

const env = hookEnv([...pairs, "HC_TERMINAL_ID=t1", `HC_TERMINAL_SOCKET=${socket}`]);
const { code, stdout } = await runHook({ stdin: payloadOf({ dir, name }), env });

server.stop(true);
writeFileSync(
	`${dir}/hc-requests`,
	requests
		.toSorted()
		.map((line) => `${line}\n`)
		.join(""),
);
process.stdout.write(withoutRepo(stdout));
process.exitCode = code;
