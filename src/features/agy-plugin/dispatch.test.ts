import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { stateFolderLayer } from "#src/client/state-folder/index.ts";
import { dispatch, type Handlers } from "./dispatch.ts";
import { agyHook } from "./index.ts";
import { recordedPayloads } from "./payloads.fixture.ts";

const encode = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const payloads = {
	SessionStart: recordedPayloads.SessionStart,
	PreToolUse: recordedPayloads.PreToolUse.run_command,
	PostToolUse: recordedPayloads.PostToolUse.run_command,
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
	{ name: "that names no role", env: {}, role: "" },
	{ name: "that names a role", env: { PI_OWNED_WORK_ROLE: "leaf" }, role: "leaf" },
])(
	"in an env $name, each event's handler gets its decoded input and the env, and its answer is printed",
	({ env, role }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { handled, hook } = recording();
				const answers = yield* answersOf(hook, env);

				expect({ answers, handled }).toEqual({
					answers: [
						'{"injectSteps":[{"systemMessage":{"systemMessage":"You are the root."}}]}',
						'{"decision":"deny","reason":"leaves run no tests"}',
						"{}",
					],
					handled: [
						`SessionStart in /home/u/work as ${role}`,
						"PreToolUse run_command",
						'PostToolUse run_command error ""',
					],
				});
			}),
		),
);

const repo = `${import.meta.dirname}/../../..`;

const agentDir = `${repo}/agent`;

const binDir = `${agentDir}/bin`;

const inRepo = { ...payloads.SessionStart, cwd: repo };

const rootEnv = { PATH: `${binDir}:${Bun.env["PATH"] ?? ""}`, PI_OWNED_WORK_ROLE: "root" };

const agyPromptStdout = Effect.promise(() => {
	const run = Bun.spawn([`${binDir}/agy-prompt`], { cwd: repo, env: rootEnv, stdout: "pipe", stderr: "inherit" });

	return new Response(run.stdout).text();
});

const services = Layer.provideMerge(stateFolderLayer, NodeServices.layer);

const spawnLimit = { timeout: 60_000 };

const decoys = `${Bun.env["TMPDIR"] ?? "/tmp"}/agy-hook-decoy-${String(process.pid)}`;

const removeDecoys = Effect.promise(() => Bun.$`rm -rf ${decoys}`.quiet());

test(
	"in an env that names no role, the shipped SessionStart injects the root prompt of its own agent folder's agy-prompt, whatever agy-prompt PATH holds",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				yield* Effect.promise(() => Bun.write(`${decoys}/agy-prompt`, "#!/bin/sh\necho decoy\n"));
				yield* Effect.promise(() => Bun.$`chmod +x ${decoys}/agy-prompt`.quiet());

				const bare = { PATH: `${decoys}:${Bun.env["PATH"] ?? ""}` };
				const answer = yield* Effect.flatMap(encode(inRepo), (stdin) => agyHook({ stdin, env: bare, agentDir }));
				const prompt = yield* agyPromptStdout;
				const injected = yield* encode({ injectSteps: [{ systemMessage: { systemMessage: prompt } }] });

				expect({ answer, holdsTools: Str.includes("<tools>")(prompt) }).toEqual({
					answer: injected,
					holdsTools: true,
				});
			}).pipe(Effect.ensuring(removeDecoys), Effect.provide(services)),
		),
	spawnLimit,
);

const hookBin = `${binDir}/agy-hook`;

const hookRun = (stdin: string, env: Environment) =>
	Effect.gen(function* () {
		const run = Bun.spawn([hookBin], { stdin: new Blob([stdin]), env, stdout: "pipe", stderr: "pipe" });

		return yield* Effect.all({
			code: Effect.promise(() => run.exited),
			stdout: Effect.promise(() => new Response(run.stdout).text()),
			stderr: Effect.promise(() => new Response(run.stderr).text()),
		});
	});

const bareEnv = { PATH: Bun.env["PATH"] ?? "" };

test.each([
	{ name: "is not JSON", stdin: "not json" },
	{ name: "names an event the plugin does not register", stdin: '{"hookEventName":"Stop"}' },
])("agy-hook denies the tool call on stdout, says why on stderr and exits 0 when its stdin $name", ({ stdin }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { code, stdout, stderr } = yield* hookRun(stdin, bareEnv);

			expect({
				code,
				denied: Str.startsWith('{"decision":"deny","reason":"agy-hook: ')(stdout),
				said: Str.startsWith("agy-hook: ")(stderr),
			}).toEqual({ code: 0, denied: true, said: true });
		}),
	),
);

test(
	"agy-hook answers {} on stdout, says why agy-prompt failed on stderr and exits 0 for a SessionStart under a role that is none of root, owner and leaf",
	() =>
		Effect.runPromise(
			Effect.gen(function* () {
				const { code, stdout, stderr } = yield* Effect.flatMap(encode(inRepo), (stdin) =>
					hookRun(stdin, { ...bareEnv, PI_OWNED_WORK_ROLE: "boss" }),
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
