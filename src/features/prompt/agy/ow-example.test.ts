import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { ControlRequest, listen, ow } from "#src/client/control-socket/index.ts";

const scratch = scratchFolder("agy-ow-example");
const services = Layer.provideMerge(briefSourcesLayer, NodeServices.layer);

test("the shared ow example sends the assignment on stdin with a separate model and thinking level", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const text = yield* fs.readFileString(`${import.meta.dirname}/root.md`);

			const example = yield* Effect.fromOption(
				Str.match(/```sh\now (?<line>delegate [^\n]+) <<'EOF'\n(?<message>[^`]+)EOF\n/u)(text),
				() => "Missing ow delegate example in root.md",
			);

			const message = example.groups?.["message"] ?? "";
			const input = Stream.make(new TextEncoder().encode(message));
			const stdin = yield* Layer.build(Stdio.layerTest({ stdin: input }));

			expect(message).toStartWith("Read ~/.pi/agent/worker.md before anything else.\n");

			const line = example.groups?.["line"] ?? "";
			const path = `${scratch}/private/pi.sock`;
			const sent: Array<typeof ControlRequest.Type> = [];

			yield* listen({
				path,
				handle: (request) =>
					Schema.decodeEffect(ControlRequest)(request).pipe(
						Effect.orDie,
						Effect.map((call) => {
							sent.push(call);

							return '{"isError":false,"details":{"ref":"d1"}}';
						}),
					),
			});

			const result = yield* ow({
				argv: Str.split(line, " "),
				env: { PI_OWNED_WORK_SOCK: path },
				cwd: scratch,
			}).pipe(Effect.provideContext(stdin));

			expect(result.exitCode).toBe(0);
			expect(sent).toEqual([
				{ tool: "delegate", params: { name: "verify", model: "astra", thinking: "medium", message }, cwd: scratch },
			]);
		}).pipe(Effect.scoped, Effect.provide(services)),
	));
