import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

const text = <Failure>(stream: Stream.Stream<Uint8Array, Failure>) => stream.pipe(Stream.decodeText, Stream.mkString);

export const exitAndStreamsOf = (command: ChildProcess.Command) =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
		spawner.spawn(command).pipe(
			Effect.flatMap((handle) =>
				Effect.all(
					{ code: handle.exitCode, stdout: text(handle.stdout), stderr: text(handle.stderr) },
					{ concurrency: 3 },
				),
			),
			Effect.scoped,
		),
	);

export const stdoutOf = <Failure>({
	command,
	failed,
}: {
	readonly command: ChildProcess.Command;
	readonly failed: (why: string, stdout: string) => Failure;
}): Effect.Effect<string, Failure, ChildProcessSpawner.ChildProcessSpawner> =>
	exitAndStreamsOf(command).pipe(
		Effect.mapError((error) => failed(error.message, "")),
		Effect.filterOrFail(
			({ code }) => code === 0,
			({ stdout, stderr }) => failed(Str.trim(stderr), stdout),
		),
		Effect.map(({ stdout }) => stdout),
	);

export const exitAndOutputOf = (
	command: ChildProcess.Command,
): Effect.Effect<
	{ readonly code: ChildProcessSpawner.ExitCode; readonly output: string },
	PlatformError.PlatformError,
	ChildProcessSpawner.ChildProcessSpawner
> =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
		spawner.spawn(command).pipe(
			Effect.flatMap((handle) =>
				Effect.all({ code: handle.exitCode, output: text(handle.all) }, { concurrency: 2 }),
			),
			Effect.scoped,
		),
	);

export const combinedOutputOf = ({
	command,
	succeedsOn,
}: {
	readonly command: ChildProcess.Command;
	readonly succeedsOn: ReadonlyArray<number>;
}): Effect.Effect<string, string, ChildProcessSpawner.ChildProcessSpawner> =>
	exitAndOutputOf(command).pipe(
		Effect.mapError((error) => error.message),
		Effect.filterOrFail(
			({ code }) => succeedsOn.includes(code),
			({ output }) => Str.trim(output),
		),
		Effect.map(({ output }) => output),
	);

export const stdoutOfBinary = <Failure>({
	binary,
	args,
	cwd,
	env,
	failed,
}: {
	readonly binary: string;
	readonly args: ReadonlyArray<string>;
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly failed: (why: string, stdout: string) => Failure;
}): Effect.Effect<string, Failure, ChildProcessSpawner.ChildProcessSpawner> =>
	stdoutOf({ command: ChildProcess.make(binary, args, { cwd, env }), failed });

export const passthrough = ({
	binary,
	args,
	...options
}: {
	readonly binary: string;
	readonly args: ReadonlyArray<string>;
	readonly env?: Readonly<Record<string, string>>;
	readonly cwd?: string;
	readonly detached?: boolean;
}): Effect.Effect<ChildProcessSpawner.ExitCode, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) => {
		const command = ChildProcess.make(binary, args, {
			stdin: "inherit",
			stdout: "inherit",
			stderr: "inherit",
			...options,
		});

		return spawner.spawn(command).pipe(
			Effect.flatMap((handle) => handle.exitCode),
			Effect.scoped,
		);
	});

export const exitWith = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});
