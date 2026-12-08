import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PI_HARNESS_AGY } from "#src/client/agy/index.ts";
import { stateFolderLayer } from "#src/client/state-folder/index.ts";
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

type Environment = Readonly<Record<string, string | undefined>>;

type Hook<Services> = (run: {
	readonly stdin: string;
	readonly env: Environment;
	readonly agentDir: string;
}) => Effect.Effect<string, Schema.SchemaError, Services>;

type Payload = (typeof payloads)[(typeof events)[number]];

const answerOf = <Services>(hook: Hook<Services>, env: Environment, payload: Payload) =>
	Effect.flatMap(encode(payload), (stdin) => hook({ stdin, env, agentDir: "/pi/agent" }));

const answersOf = <Services>(hook: Hook<Services>, env: Environment) =>
	Effect.forEach(events, (event) => answerOf(hook, env, payloads[event]));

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

const binDir = `${import.meta.dirname}/../../../agent/bin`;

const repo = `${import.meta.dirname}/../../..`;

const inRepo = { ...payloads.SessionStart, cwd: repo };

const rootEnv = { PATH: `${binDir}:${Bun.env["PATH"] ?? ""}`, PI_OWNED_WORK_ROLE: "root" };

const agyPromptStdout = Effect.promise(() => {
	const run = Bun.spawn(["agy-prompt"], { cwd: repo, env: rootEnv, stdout: "pipe", stderr: "inherit" });

	return new Response(run.stdout).text();
});

const services = Layer.provideMerge(stateFolderLayer, NodeServices.layer);

const spawnLimit = { timeout: 60_000 };

test(
	"the shipped SessionStart injects agy-prompt's stdout as one system message",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const answer = yield* answerOf(agyHook, { ...rootEnv, PI_HARNESS_AGY: "1" }, inRepo);
				const prompt = yield* agyPromptStdout;
				const injected = yield* encode({ injectSteps: [{ systemMessage: { systemMessage: prompt } }] });

				expect({ answer, holdsTools: Str.includes("<tools>")(prompt) }).toEqual({
					answer: injected,
					holdsTools: true,
				});
			}).pipe(Effect.provide(services)),
		),
	spawnLimit,
);

test("the shipped SessionStart adds nothing to a plain agy session", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const answer = yield* answerOf(agyHook, rootEnv, inRepo);

			expect(answer).toEqual("{}");
		}).pipe(Effect.provide(services)),
	));

const hookBin = `${binDir}/agy-hook`;

const plainEnv = Rec.filter(Bun.env, (_value, name) => name !== PI_HARNESS_AGY);

const hookRun = (stdin: string, env: Environment = plainEnv, cwd = process.cwd()) =>
	Effect.gen(function* () {
		const run = Bun.spawn([hookBin], { stdin: new Blob([stdin]), env, cwd, stdout: "pipe", stderr: "pipe" });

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

test(
	"agy-hook adds nothing to a plain agy session whose workspace .env sets PI_HARNESS_AGY=1 and a role",
	() => {
		const workspace = `${Bun.env["TMPDIR"] ?? "/tmp"}/agy-hook-dotenv-${String(process.pid)}`;
		const removeWorkspace = Effect.promise(() => Bun.$`rm -rf ${workspace}`.quiet());

		return Effect.runPromise(
			Effect.gen(function* () {
				yield* Effect.promise(() => Bun.write(`${workspace}/.env`, "PI_HARNESS_AGY=1\nPI_OWNED_WORK_ROLE=root\n"));

				const { code, stdout } = yield* Effect.flatMap(
					encode({ ...payloads.SessionStart, cwd: workspace }),
					(stdin) => hookRun(stdin, { ...plainEnv, PATH: rootEnv.PATH }, workspace),
				);

				expect({ code, stdout }).toEqual({ code: 0, stdout: "{}\n" });
			}).pipe(Effect.ensuring(removeWorkspace)),
		);
	},
	spawnLimit,
);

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

test(
	"agy-hook answers {} on stdout, says why agy-prompt failed on stderr and exits 0 for a harness SessionStart with no role",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { code, stdout, stderr } = yield* Effect.flatMap(encode(inRepo), (stdin) =>
					hookRun(stdin, { PATH: rootEnv.PATH, PI_HARNESS_AGY: "1" }),
				);

				expect({ code, stdout, named: Str.includes("PI_OWNED_WORK_ROLE")(stderr) }).toEqual({
					code: 0,
					stdout: "{}\n",
					named: true,
				});
			}),
		),
	spawnLimit,
);
