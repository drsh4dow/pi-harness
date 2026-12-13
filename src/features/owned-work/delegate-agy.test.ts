import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { fakeAgy } from "#devtools/testing/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { callerOf, continued, goal, services, started } from "./brief.fixture.ts";
import { modelKeyOf, modelTable } from "./models.ts";
import { Tools } from "./session/index.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const onGoogle = on("google", "gemini-4-neon");

const registry = [
	on("ultra-a", opus.id),
	onGoogle,
	on("google-ai-ultra", "gemini-4-neon"),
	on("openai-codex", "gpt-6.3-astra"),
];

type DelegateCall = Parameters<ReturnType<typeof Tools.delegate>["execute"]>[1];

const calledWith = (agy: Parameters<typeof fakeAgy>[0], call: DelegateCall) => {
	const host = services.pipe(Layer.merge(fakeAgy(agy)), piHost);
	const tool = Tools.delegate(host, ["owner", "leaf"], { dir: "/d" }, modelTable, Option.none());
	const caller = { ...callerOf(() => registry), model: onGoogle };

	return Effect.map(
		Effect.promise(() => tool.execute("call", call, undefined, undefined, caller)),
		({ isError, details }) => {
			continued.splice(0);

			const starts = Arr.map(started.splice(0), ({ brief }) => ({
				role: brief.role,
				model: modelKeyOf(brief.model),
				thinking: Option.getOrUndefined(brief.thinking),
				readOnly: brief.readOnly,
			}));

			return { isError, details, started: starts };
		},
	);
};

interface Started {
	readonly role: "owner" | "leaf";
	readonly model: string;
	readonly thinking: string | undefined;
	readonly readOnly: boolean;
}

const handed = (start: Started) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" },
	started: [start],
});

const fresh = { goal, name: "verifier", message: "Review it." };

const instructionsFolder = `${import.meta.dirname}/../../../agent/instructions`;

test.each([
	{
		name: "a lead leaf of a parent on google starts on antigravity at the alias's xhigh",
		call: { ...fresh, role: "leaf", model: "lead" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: false },
	},
	{
		name: "a lead owner of a parent on google starts on antigravity, over ACP, at the alias's xhigh",
		call: { ...fresh, role: "owner", model: "lead", design: "yours" },
		starts: { role: "owner", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: false },
	},
	{
		name: "an architect owner of a parent on google starts on openai-codex/gpt-6.3-astra at the alias's high",
		call: { ...fresh, role: "owner", model: "architect", design: "yours" },
		starts: { role: "owner", model: "openai-codex/gpt-6.3-astra", thinking: "high", readOnly: false },
	},
	{
		name: "the code-reviewer profile on lead starts a read-only leaf on antigravity at the alias's xhigh",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md` },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: true },
	},
	{
		name: "the security-auditor profile on lead starts a read-only leaf on antigravity at the alias's xhigh",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/security-auditor.md` },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: true },
	},
	{
		name: "the dispute profile on lead starts a read-only leaf on antigravity at the alias's xhigh",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/dispute.md` },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: true },
	},
	{
		name: "the comment-sicko profile on lead starts a leaf on antigravity at the alias's xhigh",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/comment-sicko.md` },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: false },
	},
	{
		name: "the code-reviewer profile called with model architect starts a read-only leaf on openai-codex/gpt-6.3-astra at high",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md`, model: "architect" },
		starts: { role: "leaf", model: "openai-codex/gpt-6.3-astra", thinking: "high", readOnly: true },
	},
	{
		name: "the code-reviewer profile called with model code starts a read-only leaf on ultra-a/claude-opus-5-5 at high",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/code-reviewer.md`, model: "code" },
		starts: { role: "leaf", model: "ultra-a/claude-opus-5-5", thinking: "high", readOnly: true },
	},
	{
		name: "the cut-pass profile starts an owner on antigravity, over ACP, at lead's xhigh",
		call: { ...fresh, instructionsFile: `${instructionsFolder}/cut-pass.md`, design: "yours" },
		starts: { role: "owner", model: "antigravity/gemini-4-neon", thinking: "xhigh", readOnly: false },
	},
	{
		name: "a leaf on a spelled google-ai-ultra/gemini-4-neon starts on antigravity at high",
		call: { ...fresh, role: "leaf", model: "google-ai-ultra/gemini-4-neon" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "high", readOnly: false },
	},
	{
		name: "an owner on a spelled antigravity/gemini-4-neon starts there, over ACP, at high",
		call: { ...fresh, role: "owner", model: "antigravity/gemini-4-neon", design: "yours" },
		starts: { role: "owner", model: "antigravity/gemini-4-neon", thinking: "high", readOnly: false },
	},
	{
		name: "an owner on a spelled google-ai-ultra/gemini-4-neon stays on it, directly, at high",
		call: { ...fresh, role: "owner", model: "google-ai-ultra/gemini-4-neon", design: "yours" },
		starts: { role: "owner", model: "google-ai-ultra/gemini-4-neon", thinking: "high", readOnly: false },
	},
	{
		name: "a continued leaf that ran on antigravity starts there again, as a leaf",
		call: { continues: "delegate-3" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: undefined, readOnly: false },
	},
	{
		name: "a continued owner that ran on google-ai-ultra/gemini-4-neon stays on it, as an owner",
		call: { continues: "delegate-4" },
		starts: { role: "owner", model: "google-ai-ultra/gemini-4-neon", thinking: undefined, readOnly: false },
	},
	{
		name: "a continued owner that ran on antigravity starts there again, as an owner",
		call: { continues: "delegate-5" },
		starts: { role: "owner", model: "antigravity/gemini-4-neon", thinking: undefined, readOnly: false },
	},
] as const)("$name", ({ call, starts }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("ready", call);

			expect(got).toEqual(handed(starts));
		}),
	),
);

const agyLoggedOut = {
	isError: true,
	details: {
		error: "BadDelegate",
		message:
			"a delegate on model antigravity/gemini-4-neon runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	started: [],
};

test.each([
	{ name: "a continued antigravity leaf", call: { continues: "delegate-3" } },
	{ name: "a continued antigravity owner", call: { continues: "delegate-5" } },
	{
		name: "a fresh owner on antigravity/gemini-4-neon",
		call: { ...fresh, role: "owner", model: "antigravity/gemini-4-neon", design: "yours" },
	},
] as const)("$name checks agy first, and is refused with BadDelegate while agy is logged out", ({ call }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("logged out", call);

			expect(got).toEqual(agyLoggedOut);
		}),
	),
);

test("a continued owner on google-ai-ultra/gemini-4-neon checks no agy, so it starts while agy is logged out", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("logged out", { continues: "delegate-4" });

			expect(got).toEqual(
				handed({ role: "owner", model: "google-ai-ultra/gemini-4-neon", thinking: undefined, readOnly: false }),
			);
		}),
	));
