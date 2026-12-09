import * as Effect from "effect/Effect";

export interface Spawned {
	readonly pid: number;
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
}

export const spawned = ({
	command,
	stdin,
	...options
}: {
	readonly command: ReadonlyArray<string>;
	readonly cwd?: string;
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly stdin?: string;
}): Effect.Effect<Spawned> =>
	Effect.gen(function* () {
		const child = Bun.spawn([...command], {
			...options,
			stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
			stdout: "pipe",
			stderr: "pipe",
		});

		const [stdout, stderr, code] = yield* Effect.promise(() =>
			Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]),
		);

		return { pid: child.pid, code, stdout, stderr };
	});

export const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);

		return true;
	} catch {
		return false;
	}
};
