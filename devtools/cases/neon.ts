import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import type { Ask } from "./run.ts";

export const neonIdentity = "agy print/pi-case-v1/gemini-4-neon-low";

const Printed = Schema.fromJsonString(Schema.Struct({ status: Schema.String, response: Schema.String }));

const agentFileOf = (systemPrompt: string) =>
	Arr.join(
		[
			"---",
			"name: pi-case",
			"description: Answer the supplied multiple choice question.",
			"mainAgent: true",
			"subagent: false",
			"tools: []",
			"---",
			systemPrompt,
		],
		"\n",
	);

const failed = (why: string, stdout: string) => ({ message: Str.isEmpty(why) ? Str.trim(stdout) : why });

export const askNeon = Effect.fn("askNeon")(function* ({ command = "agy" }: { readonly command?: string }) {
	const path = yield* Config.NonEmptyString("PATH");
	const runtimeDir = yield* Config.option(Config.String("XDG_RUNTIME_DIR"));
	const bus = yield* Config.option(Config.String("DBUS_SESSION_BUS_ADDRESS"));

	const ask: Ask<FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner> = ({ systemPrompt, question }) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const home = yield* fs.makeTempDirectoryScoped({ prefix: "pi-case-" });
			const agents = `${home}/.gemini/config/agents`;
			const cwd = `${home}/cwd`;

			yield* fs.makeDirectory(agents, { recursive: true });
			yield* fs.makeDirectory(cwd);
			yield* fs.writeFileString(`${agents}/pi-case.md`, agentFileOf(systemPrompt));

			const args = [
				"--agent",
				"pi-case",
				"--model",
				"gemini-4-neon-low",
				"--disable-slash-commands",
				"--output-format",
				"json",
				"--print-timeout",
				"20s",
				"--print",
				question,
			];

			const env = {
				HOME: home,
				PATH: path,
				XDG_RUNTIME_DIR: Option.getOrUndefined(runtimeDir),
				DBUS_SESSION_BUS_ADDRESS: Option.getOrUndefined(bus),
			};

			const stdout = yield* stdoutOf({
				command: ChildProcess.make(command, args, { cwd, env, stdin: Stream.empty }),
				failed,
			});

			const printed = yield* Schema.decodeEffect(Printed)(stdout).pipe(
				Effect.mapError(() => ({ message: Str.trim(stdout) })),
			);

			if (printed.status !== "SUCCESS") {
				return yield* Effect.fail({ message: Str.trim(stdout) });
			}

			return Str.trim(printed.response);
		}).pipe(Effect.scoped);

	return ask;
});
