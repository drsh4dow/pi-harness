import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { spawned } from "#devtools/testing/index.ts";

const pi = `${import.meta.dirname}/../../../node_modules/.bin/pi`;

const legacy = (
	folder: string,
) => `{"type":"session","version":3,"id":"12345678-1234-4321-8901-123456789012","timestamp":"2025-01-01T00:00:00.000Z","cwd":"${folder}"}
{"type":"message","id":"11111111","parentId":null,"timestamp":"2025-01-01T00:00:00.000Z","message":{"role":"system","content":"","sections":{"preamble":"PRIVATE_SYSTEM PRIVATE_PROFILE","project_context":"PRIVATE_AGENTS","addendum":"PRIVATE_APPEND"},"timestamp":1735689600000}}
{"type":"message","id":"22222222","parentId":"11111111","timestamp":"2025-01-01T00:00:01.000Z","message":{"role":"user","content":"Keep my task.","timestamp":1735689601000}}
{"type":"message","id":"33333333","parentId":"22222222","timestamp":"2025-01-01T00:00:02.000Z","message":{"role":"assistant","api":"openai-responses","provider":"fake","model":"m","content":[{"type":"text","text":"Understood."}],"stopReason":"stop","usage":{"input":10,"output":1,"cacheRead":0,"cacheWrite":0,"totalTokens":11,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}},"timestamp":1735689602000}}
`;

const capture = `
import {writeFileSync} from "node:fs";
export default function (pi) {
	pi.on("before_provider_request", ({payload}) => {
		writeFileSync(1, JSON.stringify(payload));
		process.exit(0);
	});
}
`;

test.each(["openai-responses", "anthropic-messages"])(
	"a resumed %s request omits previously suppressed instructions",
	(api) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const folder = yield* fs.makeTempDirectoryScoped();
				const session = `${folder}/sessions/legacy.jsonl`;

				yield* fs.makeDirectory(`${folder}/sessions`);

				yield* fs.writeFileString(session, legacy(folder));
				yield* fs.writeFileString(`${folder}/capture.ts`, capture);
				yield* fs.writeFileString(`${folder}/SYSTEM.md`, "Personal system.");
				yield* fs.writeFileString(
					`${folder}/models.json`,
					`{"providers":{"fake":{"baseUrl":"http://127.0.0.1:1","api":"${api}","apiKey":"none","models":[{"id":"m"}]}}}`,
				);

				const { code, stdout, stderr } = yield* spawned({
					command: [
						pi,
						"--session",
						session,
						"--model",
						"fake/m",
						"-e",
						`${import.meta.dirname}/../../../agent/extensions/prompt/index.ts`,
						"-e",
						"./capture.ts",
						"-p",
						"Continue.",
					],
					cwd: folder,
					env: { PATH: Bun.env["PATH"] ?? "", HOME: folder, PI_CODING_AGENT_DIR: folder },
				});

				expect(stderr).not.toContain("Extension error");
				expect(code).toBe(0);
				expect(stdout).toContain("Personal system.");
				expect(stdout).toContain("Keep my task.");
				expect(stdout).toContain("<!-- pi-routing:v1 -->");
				expect(stdout).not.toContain("PRIVATE_");
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
		),
);
