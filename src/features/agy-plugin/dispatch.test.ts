import { expect, test } from "bun:test";

import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_HARNESS_AGY } from "#src/client/agy/index.ts";
import { dispatch, type Handlers } from "./dispatch.ts";
import { agyHook } from "./index.ts";

const session = {
	artifactDirectoryPath: "/home/u/.gemini/antigravity/brain/7d1f6c1e-0b1f-4f0a-9a43-2f3c5a1d9e10",
	conversationId: "7d1f6c1e-0b1f-4f0a-9a43-2f3c5a1d9e10",
	cwd: "/home/u/repo",
	lastUserInput: "run the tests",
	modelName: "gemini-4-neon-high",
	rootConversationId: "7d1f6c1e-0b1f-4f0a-9a43-2f3c5a1d9e10",
	transcriptPath: "/home/u/.gemini/antigravity/brain/7d1f6c1e-0b1f-4f0a-9a43-2f3c5a1d9e10/transcript_full.jsonl",
	workspacePaths: ["/home/u/repo"],
};

const toolCall = { id: "toolu_01", name: "run_command", args: { CommandLine: "bun test", Cwd: "/home/u/repo" } };

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const payloads = {
	SessionStart: { ...session, hookEventName: "SessionStart" },
	PreToolUse: { ...session, hookEventName: "PreToolUse", stepIdx: 4, toolCall },
	PostToolUse: { ...session, hookEventName: "PostToolUse", stepIdx: 4, toolCall, error: "" },
};

const events = ["SessionStart", "PreToolUse", "PostToolUse"] as const;

const answersOf = (
	hook: typeof agyHook,
	env: Readonly<Record<string, string | undefined>>,
): Effect.Effect<ReadonlyArray<string>, Schema.SchemaError> =>
	Effect.forEach(events, (event) =>
		Effect.flatMap(encode(payloads[event]), (stdin) => hook({ stdin, env, agentDir: "/pi/agent" })),
	);

const recording = () => {
	const handled: Array<string> = [];

	const handlers: Handlers = {
		SessionStart: ({ input, env }) =>
			Effect.sync(() => {
				handled.push(`SessionStart in ${input.cwd} as ${env["PI_OWNED_WORK_ROLE"] ?? ""}`);

				return { injectSteps: [{ systemMessage: { systemMessage: "You are the root." } }] };
			}),
		PreToolUse: ({ input }) =>
			Effect.sync(() => {
				handled.push(`PreToolUse ${input.toolCall.name}`);

				return { decision: "deny", reason: "leaves run no tests" };
			}),
		PostToolUse: ({ input }) =>
			Effect.sync(() => {
				handled.push(`PostToolUse ${input.toolCall.name} error "${input.error ?? "absent"}"`);

				return {};
			}),
	};

	return { handled, hook: dispatch(handlers) };
};

test.each([
	{ name: "no PI_HARNESS_AGY", env: { PI_OWNED_WORK_ROLE: "root" } },
	{ name: "PI_HARNESS_AGY other than 1", env: { PI_HARNESS_AGY: "0", PI_OWNED_WORK_ROLE: "root" } },
])("with $name, a plain agy session's tool calls are allowed and no handler runs", ({ env }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { handled, hook } = recording();

			expect({ answers: yield* answersOf(hook, env), handled }).toEqual({
				answers: ["{}", '{"decision":"allow"}', "{}"],
				handled: [],
			});
		}),
	),
);

test("with PI_HARNESS_AGY=1, each event's handler gets its decoded input and the env, and its answer is printed", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { handled, hook } = recording();
			const answers = yield* answersOf(hook, { PI_HARNESS_AGY: "1", PI_OWNED_WORK_ROLE: "root" });

			expect({ answers, handled }).toEqual({
				answers: [
					'{"injectSteps":[{"systemMessage":{"systemMessage":"You are the root."}}]}',
					'{"decision":"deny","reason":"leaves run no tests"}',
					"{}",
				],
				handled: [
					"SessionStart in /home/u/repo as root",
					"PreToolUse run_command",
					'PostToolUse run_command error ""',
				],
			});
		}),
	));

test("the shipped handlers allow every tool call and add nothing to a harness session", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const answers = yield* answersOf(agyHook, { PI_HARNESS_AGY: "1", PI_OWNED_WORK_ROLE: "leaf" });

			expect(answers).toEqual(["{}", '{"decision":"allow"}', "{}"]);
		}),
	));

const hookBin = `${import.meta.dirname}/../../../agent/bin/agy-hook`;

const plainEnv = Rec.filter(Bun.env, (_value, name) => name !== PI_HARNESS_AGY);

const hookRun = (stdin: string) =>
	Effect.gen(function* () {
		const run = Bun.spawn([hookBin], { stdin: new Blob([stdin]), env: plainEnv, stdout: "pipe", stderr: "pipe" });

		return yield* Effect.all({
			code: Effect.promise(() => run.exited),
			stdout: Effect.promise(() => new Response(run.stdout).text()),
			stderr: Effect.promise(() => new Response(run.stderr).text()),
		});
	});

test("agy-hook answers a plain agy session's PreToolUse on stdout with an explicit allow and exits 0", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* Effect.flatMap(encode(payloads.PreToolUse), hookRun);

			expect(got).toEqual({ code: 0, stdout: '{"decision":"allow"}\n', stderr: "" });
		}),
	));

test.each([
	{ name: "is not JSON", stdin: "not json" },
	{ name: "names an event the plugin does not register", stdin: '{"hookEventName":"Stop"}' },
])("agy-hook prints nothing on stdout, says why on stderr and exits 1 when its stdin $name", ({ stdin }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { code, stdout, stderr } = yield* hookRun(stdin);

			expect({ code, stdout, said: Str.startsWith("agy-hook: ")(stderr) }).toEqual({
				code: 1,
				stdout: "",
				said: true,
			});
		}),
	),
);

test("agy-hook prints nothing on stdout, names the missing key on stderr and exits 1 for a PreToolUse with no tool call", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { code, stdout, stderr } = yield* Effect.flatMap(
				encode({ ...session, hookEventName: "PreToolUse", stepIdx: 4 }),
				hookRun,
			);

			expect({
				code,
				stdout,
				said: Str.startsWith("agy-hook: ")(stderr),
				named: Str.includes('["toolCall"]')(stderr),
			}).toEqual({ code: 1, stdout: "", said: true, named: true });
		}),
	));
