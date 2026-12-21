import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { fakeServer, nativeRules } from "#devtools/driver/index.ts";
import { spawned } from "#devtools/testing/index.ts";

const repo = `${import.meta.dirname}/../../..`;

const pi = `${repo}/node_modules/.bin/pi`;

const linked = ["skills", "prompts", "instructions", "references", "bin"];

const extensions = ["prompt", "loaded"];

const reply = Arr.join(
	Arr.map(
		[
			'{"id":"c","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Done."}}]}',
			'{"id":"c","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}',
			"[DONE]",
		],
		(data) => `data: ${data}\n\n`,
	),
	"",
);

const home = Bun.env["HOME"] ?? "";

const path = Arr.join(
	Arr.filter(Str.split(Bun.env["PATH"] ?? "", ":"), (folder) => !Str.startsWith(`${home}/.pi`)(folder)),
	":",
);

test.each([
	{ source: "present", prompt: "Custom instructions." },
	{ source: "absent", prompt: "" },
	{ source: "blank", prompt: " \n " },
])("in pi on node, the primary requires SYSTEM.md: $source", ({ prompt, source }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const bodies: Array<string> = [];

			const server = yield* fakeServer((body) => {
				bodies.push(body);

				return new Response(reply, { headers: { "content-type": "text/event-stream" } });
			});

			const folder = yield* fs.makeTempDirectoryScoped();
			const baseUrl = `http://127.0.0.1:${String(server.port)}/v1`;

			yield* fs.makeDirectory(`${folder}/extensions`);

			if (Str.isNonEmpty(prompt)) {
				yield* fs.writeFileString(`${folder}/SYSTEM.md`, prompt);
			}

			yield* fs.writeFileString(`${folder}/primary.md`, "Primary only.");
			yield* fs.writeFileString(`${folder}/AGENTS.md`, "Project instructions.");
			yield* Effect.forEach(linked, (name) => fs.symlink(`${repo}/agent/${name}`, `${folder}/${name}`));
			yield* Effect.forEach(extensions, (name) =>
				fs.symlink(`${repo}/agent/extensions/${name}`, `${folder}/extensions/${name}`),
			);
			yield* fs.writeFileString(
				`${folder}/models.json`,
				`{"providers":{"fake":{"baseUrl":"${baseUrl}","api":"openai-completions","apiKey":"none","models":[{"id":"m"}]}}}`,
			);
			yield* fs.writeFileString(
				`${folder}/settings.json`,
				'{"defaultProvider":"fake","defaultModel":"m","defaultProjectTrust":"always","defaultTools":["+codemode"]}',
			);

			const { code, stderr } = yield* spawned({
				command: [
					pi,
					"--no-session",
					"--model",
					"fake/m",
					"--append-system-prompt",
					"Appended instructions.",
					"-p",
					"hi",
				],
				cwd: folder,
				env: { PATH: path, HOME: folder, PI_CODING_AGENT_DIR: folder },
			});

			if (source !== "present") {
				expect(bodies).toEqual([]);
				expect(stderr).toContain("SYSTEM.md");

				return;
			}

			const [body = ""] = bodies;

			expect(stderr).not.toMatch(/Extension error|Bun is not defined|left out of the prompt/u);
			expect(code).toBe(0);
			expect(body).toContain('"role":"user"');
			expect(body).toContain('"name":"read"');
			expect(body).toContain(prompt);
			expect(body).toContain("Primary only.");
			expect(body).toContain(Str.replaceAll("\n", String.raw`\n`)(nativeRules));
			expect(body).toContain("<available_skills");
			expect(body).toContain("<!-- pi-routing:v3 -->");
			expect(body).not.toMatch(/Project instructions\.|Appended instructions\.|Pi documentation/u);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	),
);
