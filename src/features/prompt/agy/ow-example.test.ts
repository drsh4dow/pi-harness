import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { DOMParser } from "linkedom";

import { scratchFolder } from "#devtools/testing/index.ts";
import { briefSourcesLayer } from "#src/client/brief-sources/index.ts";
import { ControlRequest, listen, ow } from "#src/client/control-socket/index.ts";
import { agyPromptOf, agySkillEnv } from "./index.ts";

const scratch = scratchFolder("agy-ow-example");
const services = Layer.provideMerge(briefSourcesLayer, NodeServices.layer);

interface PromptXml {
	readonly querySelector: (selector: string) => { readonly textContent: string | null } | null;
}

test("the shared ow example sends the assignment on stdin with a separate model and thinking level", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const path = `${scratch}/private/pi.sock`;

			const env = {
				PI_OWNED_WORK_ROLE: "root",
				PI_OWNED_WORK_SOCK: path,
				...(yield* agySkillEnv(`${import.meta.dirname}/../../../../agent`, { cwd: scratch, skills: [] })),
			};

			const { prompt } = yield* agyPromptOf({ agentDir: scratch, cwd: scratch, role: "root", env });
			const xml: PromptXml = new DOMParser().parseFromString(`<prompt>${prompt}</prompt>`, "text/xml");
			const text = xml.querySelector("tools example")?.textContent ?? "";

			const example = yield* Effect.fromOption(
				Str.match(/^ow (?<line>delegate [^\n]+) <<'EOF'\n(?<message>.+\n)EOF$/su)(Str.trim(text)),
				() => "Missing ow delegate example in the ACP prompt",
			);

			const message = example.groups?.["message"] ?? "";
			const input = Stream.make(new TextEncoder().encode(message));
			const stdin = yield* Layer.build(Stdio.layerTest({ stdin: input }));

			expect(message).toBe("Verify the retry limit of three attempts. Read only. No external changes.\n");

			const line = example.groups?.["line"] ?? "";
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

			const result = yield* ow({ argv: Str.split(line, " "), env, cwd: scratch }).pipe(Effect.provideContext(stdin));

			expect(result.exitCode).toBe(0);
			expect(sent).toEqual([
				{ tool: "delegate", params: { name: "verify", model: "astra", thinking: "medium", message }, cwd: scratch },
			]);
		}).pipe(Effect.scoped, Effect.provide(services)),
	));
