import { afterAll, expect } from "bun:test";

import * as Effect from "effect/Effect";

export const repo = `${import.meta.dirname}/../..`;
export const bin = `${repo}/node_modules/.bin`;

const oxlintConfig = Bun.pathToFileURL(`${repo}/oxlint.config.ts`).href;

export interface Ran {
	readonly code: number;
	readonly stdout: string;
	readonly output: string;
}

export const scratchFor = (name: string): string => {
	const folder = `${Bun.env["TMPDIR"] ?? "/tmp"}/${name}-${process.pid}`;

	afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${folder}`)));

	return folder;
};

export const run = ({
	cwd,
	command,
}: {
	readonly cwd: string;
	readonly command: ReadonlyArray<string>;
}): Effect.Effect<Ran> =>
	Effect.gen(function* () {
		const child = Bun.spawn([...command], { cwd, stdout: "pipe", stderr: "pipe" });

		const [stdout, stderr, code] = yield* Effect.promise(() =>
			Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]),
		);

		return { code, stdout, output: stdout + stderr };
	});

export const rejects = ({
	setup,
	command,
	messages,
}: {
	readonly setup: Effect.Effect<string>;
	readonly command: ReadonlyArray<string>;
	readonly messages: ReadonlyArray<string>;
}): Promise<void> =>
	Effect.runPromise(
		Effect.gen(function* () {
			const dir = yield* setup;
			const { code, output } = yield* run({ cwd: dir, command });

			expect(code).not.toBe(0);

			for (const message of messages) {
				expect(output).toContain(message);
			}
		}),
	);

export const workspaceOf = (dir: string): Effect.Effect<string> =>
	Effect.gen(function* () {
		yield* Effect.promise(
			() =>
				Bun.$`mkdir -p ${dir} && ln -s ${repo}/node_modules ${dir}/node_modules && cp ${repo}/tsconfig.json ${dir}/`,
		);
		yield* Effect.promise(() =>
			Bun.write(
				`${dir}/package.json`,
				`{ "type": "module", "imports": { "#src/*": "./src/*", "#devtools/*": "./devtools/*" } }\n`,
			),
		);
		yield* Effect.promise(() => Bun.write(`${dir}/oxlint.config.ts`, `export { default } from "${oxlintConfig}";\n`));

		return dir;
	});

export const copyOf = ({ fixture, dir }: { readonly fixture: string; readonly dir: string }): Effect.Effect<string> =>
	Effect.andThen(
		Effect.promise(() => Bun.$`mkdir -p ${dir} && cp -r ${import.meta.dirname}/fixtures/${fixture}/. ${dir}`),
		workspaceOf(dir),
	);
