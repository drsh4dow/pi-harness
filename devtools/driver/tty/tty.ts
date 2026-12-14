import type * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import type * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { ScenarioFailed } from "#devtools/driver/failed.ts";
import { plainOf } from "./plain.ts";

export type TuiKey = "Enter" | "Escape" | "Ctrl+C" | "Ctrl+D" | "Up" | "Down" | "Backspace";

interface Tty {
	readonly write: (text: string) => Effect.Effect<void>;
	readonly press: (key: TuiKey) => Effect.Effect<void>;
	readonly screen: Effect.Effect<string>;
	readonly mark: Effect.Effect<number>;
	readonly waitFor: (
		what: string,
		within: Duration.Input,
		match: (text: string) => boolean,
	) => Effect.Effect<string, ScenarioFailed>;
	readonly capture: (label: string) => Effect.Effect<string, ScenarioFailed>;
	readonly close: Effect.Effect<number>;
	readonly exited: Effect.Effect<number>;
}

export interface TuiRequest {
	readonly name: string;
	readonly model?: string;
	readonly providers?: Readonly<Record<string, Schema.JsonObject>>;
	readonly env?: Readonly<Record<string, string>>;
	readonly args?: ReadonlyArray<string>;
	readonly shareProject?: boolean;
	readonly cols?: number;
	readonly rows?: number;
}

export interface TuiRoot extends Tty {
	readonly project: string;
	readonly sessions: string;
}

const keys: Readonly<Record<TuiKey, string>> = {
	Enter: "\r",
	Escape: "\u001B",
	"Ctrl+C": "\u0003",
	"Ctrl+D": "\u0004",
	Up: "\u001B[A",
	Down: "\u001B[B",
	Backspace: "\u007F",
};

const failed = (message: string) => ScenarioFailed.make({ message });

const lastOf = (buffer: string) => `the terminal last showed:\n${Str.takeRight(buffer, 1500)}`;

export const openTty = Effect.fn("openTty")(function* (request: {
	readonly argv: readonly [string, ...Array<string>];
	readonly cwd: string;
	readonly env: Readonly<Record<string, string>>;
	readonly cols: number;
	readonly rows: number;
	readonly folder: string;
}) {
	const fs = yield* FileSystem.FileSystem;
	const chunks = yield* Queue.unbounded<Uint8Array, Cause.Done>();
	const plain = yield* SubscriptionRef.make("");

	const [command] = request.argv;

	const proc = yield* Effect.try({
		try: () =>
			Bun.spawn([...request.argv], {
				cwd: request.cwd,
				env: request.env,
				terminal: {
					cols: request.cols,
					rows: request.rows,
					name: "xterm-256color",
					data: (_terminal, chunk) => {
						Queue.offerUnsafe(chunks, chunk);
					},
					exit: () => {
						Queue.endUnsafe(chunks);
					},
				},
			}),
		catch: (error) => failed(`${command} did not start in a terminal: ${String(error)}`),
	});

	const { terminal } = proc;

	if (terminal === undefined) {
		return yield* failed(`${command} started with no terminal`);
	}

	const exited = Effect.promise(() => proc.exited);

	const reader = yield* Stream.fromQueue(chunks).pipe(
		Stream.tap((chunk) => fs.writeFile(`${request.folder}/pty.raw.log`, chunk, { flag: "a" })),
		Stream.decodeText,
		Stream.mapAccum(
			() => "",
			(carried, chunk) => {
				const { plain: text, rest } = plainOf({ carried, chunk });

				return [rest, [text]];
			},
		),
		Stream.tap((text) => fs.writeFileString(`${request.folder}/pty.plain.log`, text, { flag: "a" })),
		Stream.runForEach((text) => SubscriptionRef.update(plain, (buffer) => buffer + text)),
		Effect.mapError((error) => failed(`could not record the terminal output: ${error.message}`)),
		Effect.forkScoped,
	);

	const settled = Effect.tap(exited, () => Fiber.await(reader).pipe(Effect.timeout("2 seconds"), Effect.ignore));

	const signal = (name: NodeJS.Signals) =>
		Effect.sync(() => {
			proc.kill(name);
		});

	const close = signal("SIGTERM").pipe(
		Effect.andThen(settled),
		Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.andThen(signal("SIGKILL"), settled) }),
		Effect.ensuring(
			Effect.sync(() => {
				terminal.close();
			}),
		),
	);

	yield* Effect.addFinalizer(() => close);

	const write = (text: string) =>
		Effect.sync(() => {
			terminal.write(text);
		});

	const waitFor: Tty["waitFor"] = (what, within, match) => {
		const ended = Effect.gen(function* () {
			yield* Fiber.join(reader);

			const code = yield* exited;
			const buffer = yield* SubscriptionRef.get(plain);

			if (match(buffer)) {
				return buffer;
			}

			return yield* failed(`${command} exited ${String(code)} before ${what}; ${lastOf(buffer)}`);
		});

		const seen = SubscriptionRef.changes(plain).pipe(
			Stream.filter(match),
			Stream.runHead,
			Effect.flatMap(Option.match({ onSome: Effect.succeed, onNone: () => ended })),
		);

		const timedOut = Effect.gen(function* () {
			const buffer = yield* SubscriptionRef.get(plain);
			const seconds = String(Duration.toSeconds(within));

			return yield* failed(`timed out after ${seconds} s waiting for ${what}; ${lastOf(buffer)}`);
		});

		return Effect.raceFirst(seen, ended).pipe(Effect.timeoutOrElse({ duration: within, orElse: () => timedOut }));
	};

	const capture = (label: string) => {
		const file = `${request.folder}/${label}.screen.txt`;

		return SubscriptionRef.get(plain).pipe(
			Effect.flatMap((buffer) => fs.writeFileString(file, buffer)),
			Effect.as(file),
			Effect.mapError((error) => failed(`could not capture ${label} to ${file}: ${error.message}`)),
		);
	};

	return {
		write,
		press: (key) => write(keys[key]),
		screen: SubscriptionRef.get(plain),
		mark: SubscriptionRef.get(plain).pipe(Effect.map((buffer) => buffer.length)),
		waitFor,
		capture,
		close,
		exited,
	} satisfies Tty;
});
