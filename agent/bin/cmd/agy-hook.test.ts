import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { scratchFolder, spawned } from "#devtools/testing/index.ts";

const scratch = scratchFolder("agy-hook-command");

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const workerEnv = {
	PATH: Bun.env["PATH"] ?? "",
	HOME: scratch,
	XDG_CACHE_HOME: `${scratch}/cache`,
	PI_OWNED_WORK_ROLE: "worker",
	PI_OWNED_WORK_LEVEL: "3",
	PI_OWNED_WORK_SLICE: "pi-ow-test",
	PI_OWNED_WORK_BRIEF: `${scratch}/worker-1.delegate-1.brief.json`,
	PI_OWNED_WORK_SOCK: `${scratch}/pi-ow-43.sock`,
	PI_OWNED_WORK_AGY_AGENT: "pi-worker",
	PI_OWNED_WORK_AGY_LOG: `${scratch}/worker-1.agy.log`,
};

const preToolUse = {
	hookEventName: "PreToolUse",
	conversationId: "c1",
	cwd: scratch,
	transcriptPath: `${scratch}/brain/transcript.jsonl`,
	workspacePaths: [scratch],
	toolCall: { id: "call_1", name: "run_command", args: { CommandLine: "bun test", WaitMsBeforeAsync: 5000 } },
};

test(
	"agy-hook reads a PreToolUse payload on stdin and prints its answer on stdout, with the worker's checks run through its own agent/bin/check",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const path = yield* Path.Path;
				const agentDir = path.resolve(import.meta.dirname, "../..");
				const stdin = yield* encode(preToolUse);
				const { code, stdout } = yield* spawned({ command: [`${agentDir}/bin/agy-hook`], stdin, env: workerEnv });

				const answer = yield* encode({
					decision: "allow",
					overwrite: { CommandLine: `'${agentDir}/bin/check' --nice -- bun test` },
				});

				expect({ code, stdout }).toEqual({ code: 0, stdout: `${answer}\n` });
			}).pipe(Effect.provide(NodeServices.layer)),
		),
	{ timeout: 30_000 },
);
