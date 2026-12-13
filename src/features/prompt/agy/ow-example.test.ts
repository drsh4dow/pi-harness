import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { ControlRequest, listen, ow } from "#src/client/control-socket/index.ts";

const scratch = scratchFolder("agy-root-ow-example");

const brief = "<the brief>\n";

const typedBrief = Stdio.layerTest({ stdin: Stream.make(new TextEncoder().encode(brief)) });

const runtime = ManagedRuntime.make(
	Layer.mergeAll(Layer.provideMerge(briefSourcesLayer, NodeServices.layer), typedBrief),
);

const shellWords = (line: string) =>
	Arr.map(
		Arr.fromIterable(Str.matchAll(/"(?<quoted>[^"]*)"|(?<word><[^<>]*>|\S+)/gu)(line)),
		({ groups }) => groups?.["quoted"] ?? groups?.["word"] ?? "",
	);

const exampleArgv = Effect.fn("exampleArgv")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;
	const text = yield* fs.readFileString(`${import.meta.dirname}/${file}`);

	const line = Str.match(/```sh\n(?<line>ow delegate [^\n]*)\n/u)(text).pipe(
		Option.flatMapNullishOr(({ groups }) => groups?.["line"]),
		Option.getOrElse(() => ""),
	);

	const words = Arr.drop(shellWords(line), 1);

	return Arr.takeWhile(words, (word) => !Str.startsWith("<<")(word));
});

const sentBy = (argv: ReadonlyArray<string>, socket: string) =>
	Effect.gen(function* () {
		const path = `${scratch}/${socket}/pi.sock`;
		const sent: Array<typeof ControlRequest.Type> = [];

		yield* listen({
			path,
			handle: (line) =>
				Schema.decodeEffect(ControlRequest)(line).pipe(
					Effect.orDie,
					Effect.map((request) => {
						sent.push(request);

						return '{"isError":false,"details":{"ref":"d1"}}';
					}),
				),
		});

		const { exitCode } = yield* ow({ argv, env: { PI_OWNED_WORK_SOCK: path }, cwd: scratch });

		return { exitCode, sent };
	});

test.each([
	{
		name: "root prompt's",
		file: "root.md",
		gives: "the goal and state folder a root must give",
		params: {
			name: "<n>",
			role: "leaf",
			model: "<alias>",
			goal: "<the user's goal in one sentence>",
			state: "<state folder>",
		},
	},
	{
		name: "owner prompt's",
		file: "owner.md",
		gives: "a leaf on code, leaving the goal and state folder to the owner's own",
		params: { role: "leaf", name: "<n>", model: "code" },
	},
])("the $name ow delegate example sends a delegate call that names $gives", ({ file, params }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const argv = yield* exampleArgv(file);
			const outcome = yield* Effect.scoped(sentBy(argv, file));

			expect(outcome).toEqual({
				exitCode: 0,
				sent: [{ tool: "delegate", params: { ...params, message: brief }, cwd: scratch }],
			});
		}),
	),
);
