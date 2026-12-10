import type * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";

export interface Output {
	readonly stdout: string;
	readonly stderr: string;
}

export interface Ran {
	readonly exitCode: number;
	readonly output: Option.Option<Output>;
}

export const keptBytes = 1024 * 1024;

const keeper = () => {
	const chunks: Array<Uint8Array> = [];
	let bytes = 0;

	const keep = (chunk: Uint8Array) =>
		Effect.sync(() => {
			bytes += chunk.length;

			if (bytes <= keptBytes) {
				chunks.push(chunk);
			}
		});

	return { keep, bytes: () => bytes, text: () => new TextDecoder().decode(Buffer.concat(chunks)) };
};

export const runShown = ({
	command: [file, ...args],
	cwd,
}: {
	readonly command: Arr.NonEmptyReadonlyArray<string>;
	readonly cwd: string;
}): Effect.Effect<Ran, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio> =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const stdio = yield* Stdio.Stdio;
			const [out, err] = [keeper(), keeper()];
			const handle = yield* spawner.spawn(ChildProcess.make(file, args, { cwd, stdin: "inherit", detached: false }));
			const stdout = handle.stdout.pipe(Stream.tap(out.keep), Stream.run(stdio.stdout({ endOnDone: false })));
			const stderr = handle.stderr.pipe(Stream.tap(err.keep), Stream.run(stdio.stderr({ endOnDone: false })));
			const [exitCode] = yield* Effect.all([handle.exitCode, stdout, stderr], { concurrency: 3 });
			const kept = out.bytes() + err.bytes() <= keptBytes;

			return { exitCode, output: kept ? Option.some({ stdout: out.text(), stderr: err.text() }) : Option.none() };
		}),
	);

export const said = (line: string) =>
	Effect.flatMap(Stdio.Stdio, (stdio) => Stream.run(Stream.make(`${line}\n`), stdio.stderr({ endOnDone: false })));

type Written = "stdout" | "stderr";

export const shownWhenDone =
	(header: string) =>
	<Value, Failure, Services>(body: Effect.Effect<Value, Failure, Services>) =>
		Effect.gen(function* () {
			const stdio = yield* Stdio.Stdio;
			const held: Array<readonly [Written, string | Uint8Array]> = [["stderr", `${header}\n`]];

			const hold = (to: Written) => () =>
				Sink.forEach((chunk: string | Uint8Array) =>
					Effect.sync(() => {
						held.push([to, chunk]);
					}),
				);

			const holding = Stdio.make({
				args: stdio.args,
				stdin: stdio.stdin,
				stdout: hold("stdout"),
				stderr: hold("stderr"),
			});

			const show = Effect.forEach(
				held,
				([to, chunk]) =>
					Stream.run(
						Stream.make(chunk),
						to === "stdout" ? stdio.stdout({ endOnDone: false }) : stdio.stderr({ endOnDone: false }),
					),
				{ discard: true },
			);

			return yield* body.pipe(Effect.provideService(Stdio.Stdio, holding), Effect.ensuring(Effect.ignore(show)));
		});

export const replay = ({ stdout, stderr }: Output) =>
	Effect.gen(function* () {
		const stdio = yield* Stdio.Stdio;

		yield* Stream.make(stdout).pipe(Stream.run(stdio.stdout({ endOnDone: false })));
		yield* Stream.make(stderr).pipe(Stream.run(stdio.stderr({ endOnDone: false })));
	});
