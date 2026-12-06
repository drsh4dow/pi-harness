import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeStream from "@effect/platform-node/NodeStream";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import type * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { guardedFolders } from "./tripwire.ts";

const marker = "PI_DRIVER_SERVICE";

const readOnlyKey = "PI_DRIVER_READ_ONLY";

const Folders = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

export const inService = (env: Readonly<Record<string, string | undefined>>): boolean => env[marker] === "1";

export const mountedReadOnly = (env: Readonly<Record<string, string | undefined>>): ReadonlyArray<string> =>
	Option.getOrElse(Schema.decodeUnknownOption(Folders)(env[readOnlyKey]), () => []);

export const stdinEnded = Stream.runDrain(NodeStream.fromReadable({ evaluate: () => process.stdin })).pipe(
	Effect.ignore,
	Effect.andThen(Effect.interrupt),
);

const serviceArgv = Effect.fn("serviceArgv")(function* (command: {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly argv: ReadonlyArray<string>;
	readonly readOnly: ReadonlyArray<string>;
}) {
	const readOnlyJson = yield* Schema.encodeEffect(Folders)(command.readOnly);

	return [
		"systemd-run",
		"--user",
		"--pipe",
		"--quiet",
		"--collect",
		"--same-dir",
		"--property=KillSignal=SIGKILL",
		...Arr.map(command.readOnly, (folder) => `--property=ReadOnlyPaths=${folder}`),
		...Arr.map(
			Arr.filter(Rec.keys(command.env), (key) => /^[A-Za-z_]\w*$/u.test(key)),
			(key) => `--setenv=${key}`,
		),
		`--setenv=${readOnlyKey}=${readOnlyJson}`,
		`--setenv=${marker}=1`,
		"--",
		...command.argv,
	];
});

const failureOf = (argv: Array<string>) =>
	Effect.try({ try: () => Bun.spawn(argv, { stdout: "ignore", stderr: "pipe" }), catch: String }).pipe(
		Effect.flatMap((probe) =>
			Effect.all({ code: Effect.promise(() => probe.exited), stderr: Effect.promise(() => probe.stderr.text()) }),
		),
		Effect.filterOrFail(
			({ code }) => code === 0,
			({ stderr }) => Str.trim(stderr),
		),
		Effect.flip,
		Effect.option,
	);

const exitCode: Runtime.Teardown = (exit, onExit) => {
	if (Exit.isSuccess(exit)) {
		onExit(Predicate.isNumber(exit.value) ? exit.value : 1);
	} else {
		onExit(Cause.hasInterruptsOnly(exit.cause) ? 130 : 1);
	}
};

export const runAsService = ({
	name,
	argv,
	env,
}: {
	readonly name: string;
	readonly argv: ReadonlyArray<string>;
	readonly env: Readonly<Record<string, string | undefined>>;
}) => {
	const home = env["HOME"];

	const program = Effect.gen(function* () {
		if (home === undefined) {
			yield* Console.log(
				`broken ${name}: the driver keeps your session and state folders read-only, and HOME is unset`,
			);

			return 2;
		}

		const fs = yield* FileSystem.FileSystem;

		const readOnly = yield* Effect.filter(guardedFolders(home), (folder) =>
			Effect.orElseSucceed(fs.exists(folder), () => false),
		);

		const command = yield* serviceArgv({ env, argv, readOnly });
		const failure = yield* failureOf([...Arr.takeWhile(command, (arg) => arg !== "--"), "--", "true"]);

		if (Option.isSome(failure)) {
			yield* Console.log(`broken ${name}: the driver runs a scenario as a systemd user service: ${failure.value}`);

			return 2;
		}

		const started = yield* Effect.acquireRelease(
			Effect.sync(() => Bun.spawn(command, { stdin: "pipe", stdout: "inherit", stderr: "inherit", detached: true })),
			(service) =>
				Effect.tryPromise({ try: () => Promise.resolve(service.stdin.end()), catch: String }).pipe(
					Effect.ignore,
					Effect.andThen(Effect.promise(() => service.exited)),
				),
		);

		return yield* Effect.promise(() => started.exited);
	}).pipe(Effect.scoped);

	NodeRuntime.runMain(Effect.provide(program, NodeServices.layer), {
		disableErrorReporting: true,
		teardown: exitCode,
	});
};
