import { expect, test } from "bun:test";

import type { ContextWithSystemEvent } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { spawned } from "#devtools/testing/index.ts";
import { version } from "./compose.ts";
import { resume } from "./extension.ts";

const replay = (messages: ContextWithSystemEvent["messages"]) => resume({ type: "context_with_system", messages });

const current = {
	role: "system" as const,
	content: "",
	sections: { preamble: `Personal.\n\n${version}` },
	timestamp: 1,
};

const user = { role: "user" as const, content: "Hello.", timestamp: 2 };

test("fresh prompts and section-only patches keep their positions", () => {
	const patch = { role: "system" as const, content: "", sections: { model: "Next." }, timestamp: 3 };

	expect(replay([current, user])).toBeUndefined();
	expect(replay([current, user, patch])).toBeUndefined();
});

test.each([
	{ field: "preamble", content: "", preamble: "PRIVATE_SYSTEM" },
	{ field: "v1", content: "", preamble: "## Principles\nPRIVATE_SYSTEM\n<!-- pi-routing:v1 -->" },
	{ field: "v2", content: "", preamble: "PRIVATE_SYSTEM\n<!-- pi-routing:v2 -->" },
	{ field: "content", content: "PRIVATE_CONTENT", preamble: current.sections.preamble },
])("a legacy $field is removed anywhere in the system history", ({ content, preamble }) => {
	const previous = { ...current, content, sections: { preamble } };

	expect(replay([previous, user, current])).toEqual({ messages: [current, user] });
	expect(replay([user, previous, current])).toEqual({ messages: [current, user] });
	expect(replay([current, user, previous, current])).toEqual({ messages: [current, user] });
});

const pi = `${import.meta.dirname}/../../../node_modules/.bin/pi`;

const legacy = (
	folder: string,
	v2: boolean,
) => `{"type":"session","version":3,"id":"12345678-1234-4321-8901-123456789012","timestamp":"2025-01-01T00:00:00.000Z","cwd":"${folder}"}
{"type":"message","id":"00000000","parentId":null,"timestamp":"2025-01-01T00:00:00.000Z","message":{"role":"bashExecution","command":"pwd","output":"/prior/project","exitCode":0,"cancelled":false,"truncated":false,"timestamp":1735689600000}}
{"type":"message","id":"11111111","parentId":"00000000","timestamp":"2025-01-01T00:00:00.000Z","message":{"role":"system","content":"${v2 ? "" : "PRIVATE_CONTENT"}","sections":{"preamble":"PRIVATE_SYSTEM PRIVATE_PROFILE${v2 ? " <!-- pi-routing:v2 -->" : ""}","project_context":"PRIVATE_AGENTS","addendum":"PRIVATE_APPEND"},"timestamp":1735689600000}}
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

test.each([
	{ api: "openai-responses", mid: true, v2: false },
	{ api: "anthropic-messages", mid: true, v2: false },
	{ api: "openai-responses", mid: false, v2: false },
	{ api: "anthropic-messages", mid: false, v2: false },
	{ api: "openai-responses", mid: true, v2: true },
	{ api: "anthropic-messages", mid: true, v2: true },
])(
	"a resumed $api request after !pwd omits legacy instructions (mid-conversation system messages: $mid, v2: $v2)",
	({ api, mid, v2 }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const folder = yield* fs.makeTempDirectoryScoped();
				const session = `${folder}/sessions/legacy.jsonl`;

				yield* fs.makeDirectory(`${folder}/sessions`);

				yield* fs.writeFileString(session, legacy(folder, v2));
				yield* fs.writeFileString(`${folder}/capture.ts`, capture);
				yield* fs.writeFileString(`${folder}/SYSTEM.md`, "Personal system.");
				yield* fs.writeFileString(`${folder}/primary.md`, "Primary only.");
				yield* fs.writeFileString(
					`${folder}/models.json`,
					`{"providers":{"fake":{"baseUrl":"http://127.0.0.1:1","api":"${api}","apiKey":"none","models":[{"id":"m","compat":{"supportsMidConvoSystemMessages":${String(mid)}}}]}}}`,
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
					env: {
						PATH: Bun.env["PATH"] ?? "",
						HOME: folder,
						PI_CODING_AGENT_DIR: folder,
						PI_OFFLINE: "1",
						TMPDIR: Bun.env["TMPDIR"],
					},
				});

				expect(stderr).not.toContain("Extension error");
				expect(code).toBe(0);
				expect(stdout).toContain("Personal system.");
				expect(stdout).toContain("/prior/project");
				expect(stdout).toContain("Keep my task.");
				expect(stdout).toContain("Primary only.");
				expect(stdout).toContain("<!-- pi-routing:v3 -->");
				expect(stdout).not.toContain("PRIVATE_");
				expect(stdout).not.toContain("pi-routing:v2");
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
		),
);
