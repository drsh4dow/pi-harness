import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const stubTools = (root: string) => {
	const bin = join(root, "bin");
	const started = join(root, "started");
	mkdirSync(bin);
	const stub = (name: string, body: string) => {
		writeFileSync(join(bin, name), `#!/bin/sh\necho ${name} >>"${started}"\n${body}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	stub(
		"herdr-core",
		`mkdir -p "$(dirname "$HC_SOCKET")"\necho $$ >"$XDG_RUNTIME_DIR/core.pid"\nexec ${process.execPath} -e 'Bun.listen({ unix: process.env.HC_SOCKET, socket: { data() {} } })'`,
	);
	stub("hc", `kill "$(cat "$XDG_RUNTIME_DIR/core.pid")"`);
	stub("pi", `realpath "$HOME/.pi/agent" "$PI_CODING_AGENT_DIR"`);
	symlinkSync(process.execPath, join(bin, "bun"));

	const env = {
		HOME: join(root, "caller-home"),
		XDG_RUNTIME_DIR: join(root, "caller-runtime"),
		PATH: `${bin}:/usr/bin`,
		TMPDIR: tmpdir(),
	};
	mkdirSync(env.HOME);
	mkdirSync(env.XDG_RUNTIME_DIR);
	return { env, started };
};
