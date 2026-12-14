import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import { fakeServer } from "#devtools/driver/index.ts";
import { spawned } from "#devtools/testing/index.ts";

const repo = `${import.meta.dirname}/../../..`;

const pi = `${repo}/node_modules/.bin/pi`;

const linked = [
	"playbooks",
	"principles",
	"skills",
	"roles",
	"prompts",
	"instructions",
	"references",
	"SYSTEM.md",
	"bin",
];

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

test("in pi on node, the prompt and loaded extensions load, and the request holds SYSTEM.md and the skills list but no guides", () =>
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
				'{"defaultProvider":"fake","defaultModel":"m","defaultProjectTrust":"always"}',
			);

			const { code, stderr } = yield* spawned({
				command: [pi, "--no-session", "--model", "fake/m", "-p", "hi"],
				cwd: folder,
				env: { PATH: path, HOME: folder, PI_CODING_AGENT_DIR: folder },
			});

			const [body = ""] = bodies;

			expect(stderr).not.toMatch(/Extension error|Bun is not defined|left out of the prompt/u);
			expect(code).toBe(0);
			expect(body).toContain("You're my engineering partner.");
			expect(body).toMatch(/<available_skills[^>]*>[\s\S]*\bunslop\b[\s\S]*<\/available_skills>/u);
			expect(
				Arr.filter(["<principles", "<playbooks", "<guides", "<state-file-rules>"], (tag) =>
					Str.includes(tag)(body),
				),
			).toEqual([]);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	));
