import { afterAll, expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";

import { fakeAgy } from "#devtools/testing/index.ts";
import { PI_OWNED_WORK_AGY_AGENT } from "#src/client/agy/index.ts";
import { PiCli, piCliLayer, piHost } from "#src/client/pi/index.ts";
import { callerOf, continued, services, started } from "./brief.fixture.ts";
import { launch } from "./child.ts";
import { modelKeyOf } from "./models.ts";
import { Tools } from "./session/index.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const onGoogle = on("google", "gemini-4-neon");

const registry = [
	on("ultra-a", "claude-opus-5-5"),
	onGoogle,
	on("google-ai-ultra", "gemini-4-neon"),
	on("openai-codex", "gpt-6.3-astra"),
];

type DelegateCall = Parameters<ReturnType<typeof Tools.delegate>["execute"]>[1];

const briefsOf = (agy: Parameters<typeof fakeAgy>[0], call: DelegateCall) => {
	const host = services.pipe(Layer.merge(fakeAgy(agy)), piHost);
	const tool = Tools.delegate(host, { dir: "/d" });
	const caller = { ...callerOf(() => registry), model: onGoogle };

	return Effect.map(
		Effect.promise(() => tool.execute("call", call, undefined, undefined, caller)),
		({ isError, details }) => {
			continued.splice(0);

			return { isError, details, briefs: Arr.map(started.splice(0), ({ brief }) => brief) };
		},
	);
};

const calledWith = (agy: Parameters<typeof fakeAgy>[0], call: DelegateCall) =>
	Effect.map(briefsOf(agy, call), ({ isError, details, briefs }) => ({
		isError,
		details,
		started: Arr.map(briefs, (brief) => ({
			model: modelKeyOf(brief.model),
			thinking: Option.getOrUndefined(brief.thinking),
			readOnly: brief.readOnly,
		})),
	}));

interface Started {
	readonly model: string;
	readonly thinking: string | undefined;
	readonly readOnly: boolean;
}

const handed = (start: Started) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" },
	started: [start],
});

const fresh = { name: "verifier", message: "Review it." };

const instructionsFolder = `${import.meta.dirname}/../../../agent/instructions`;

const neon = "antigravity/gemini-4-neon";

test.each([
	{
		name: "a neon worker of a parent on google starts on antigravity at Pi's default thinking",
		call: { ...fresh, model: "neon" },
		starts: { model: neon, thinking: undefined, readOnly: false },
	},
	{
		name: "a neon worker keeps the call's thinking level",
		call: { ...fresh, model: "neon", thinking: "xhigh" },
		starts: { model: neon, thinking: "xhigh", readOnly: false },
	},
	{
		name: "the code-reviewer profile called with model neon stays read-only on antigravity",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md`, model: "neon" },
		starts: { model: neon, thinking: undefined, readOnly: true },
	},
	{
		name: "the security-auditor profile starts a read-only worker on antigravity",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/security-auditor.md` },
		starts: { model: neon, thinking: undefined, readOnly: true },
	},
	{
		name: "the dispute profile starts a read-only worker on antigravity",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/dispute.md` },
		starts: { model: neon, thinking: undefined, readOnly: true },
	},
	{
		name: "the comment-sicko profile starts a worker that can edit on antigravity",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/comment-sicko.md` },
		starts: { model: neon, thinking: undefined, readOnly: false },
	},
	{
		name: "the cut-pass profile starts a worker that can edit on antigravity",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/cut-pass.md` },
		starts: { model: neon, thinking: undefined, readOnly: false },
	},
	{
		name: "the code-reviewer profile called with model astra stays read-only on openai-codex/gpt-6.3-astra",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md`, model: "astra" },
		starts: { model: "openai-codex/gpt-6.3-astra", thinking: undefined, readOnly: true },
	},
	{
		name: "the code-reviewer profile starts a read-only worker on ultra-a/claude-opus-5-5",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md` },
		starts: { model: "ultra-a/claude-opus-5-5", thinking: undefined, readOnly: true },
	},
	{
		name: "a spelled google-ai-ultra/gemini-4-neon stays on it, directly",
		call: { ...fresh, model: "google-ai-ultra/gemini-4-neon" },
		starts: { model: "google-ai-ultra/gemini-4-neon", thinking: undefined, readOnly: false },
	},
	{
		name: "a spelled antigravity/gemini-4-neon starts there",
		call: { ...fresh, model: neon },
		starts: { model: neon, thinking: undefined, readOnly: false },
	},
	{
		name: "a continued worker that ran on antigravity starts there again",
		call: { continues: "delegate-3" },
		starts: { model: neon, thinking: undefined, readOnly: false },
	},
	{
		name: "a continued worker that ran on google-ai-ultra/gemini-4-neon stays on it",
		call: { continues: "delegate-4" },
		starts: { model: "google-ai-ultra/gemini-4-neon", thinking: undefined, readOnly: false },
	},
] as const)("$name", ({ call, starts }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("ready", call);

			expect(got).toEqual(handed(starts));
		}),
	),
);

const agyLoggedOut = (named: string) => ({
	isError: true,
	details: {
		error: "BadDelegate",
		message: `a delegate on model ${neon}${named} runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model`,
	},
	started: [],
});

test.each([
	{ name: "a continued antigravity worker", call: { continues: "delegate-3" }, named: "" },
	{ name: "a fresh worker on antigravity/gemini-4-neon", call: { ...fresh, model: neon }, named: "" },
	{ name: "a fresh neon worker", call: { ...fresh, model: "neon" }, named: ", which the alias neon names," },
] as const)("$name checks agy first, and is refused with BadDelegate while agy is logged out", ({ call, named }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("logged out", call);

			expect(got).toEqual(agyLoggedOut(named));
		}),
	),
);

test.each([
	{ name: "a continued worker", call: { continues: "delegate-4" } },
	{ name: "a fresh worker", call: { ...fresh, model: "google-ai-ultra/gemini-4-neon" } },
] as const)("$name on google-ai-ultra/gemini-4-neon checks no agy, so it starts while agy is logged out", ({ call }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("logged out", call);

			expect(got).toEqual(handed({ model: "google-ai-ultra/gemini-4-neon", thinking: undefined, readOnly: false }));
		}),
	),
);

const staging = piCliLayer([]).pipe(Layer.provideMerge(NodeServices.layer), ManagedRuntime.make);

afterAll(() => staging.dispose());

const delegates = `${Bun.env["TMPDIR"] ?? "/tmp"}/owned-work-delegate-agy-${String(process.pid)}`;

const agentOf = (call: DelegateCall, level: 2 | 3) =>
	Effect.gen(function* () {
		const pi = yield* PiCli;
		const { briefs } = yield* briefsOf("ready", call);
		const brief = yield* Effect.fromOption(Arr.head(briefs));
		const childSession = { id: `child-${String(level)}`, cwd: "/", dir: delegates };
		const { env } = yield* launch(pi)({ brief, level, childSession, ref: "delegate-1", passEnv: {} });

		return Option.fromUndefinedOr(env[PI_OWNED_WORK_AGY_AGENT]);
	});

test.each([
	{
		name: "the read-only code-reviewer profile on neon",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md`, model: "neon" },
		agent: Option.some("pi-read-only"),
	},
	{
		name: "the comment-sicko profile on neon",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/comment-sicko.md` },
		agent: Option.some("pi-worker"),
	},
	{
		name: "a spelled google-ai-ultra/gemini-4-neon",
		call: { ...fresh, model: "google-ai-ultra/gemini-4-neon" },
		agent: Option.none(),
	},
] as const)("$name launches the same agy agent at either level", ({ call, agent }) =>
	staging.runPromise(
		Effect.gen(function* () {
			const agents = [yield* agentOf(call, 2), yield* agentOf(call, 3)];

			expect(agents).toEqual([agent, agent]);
		}),
	),
);
