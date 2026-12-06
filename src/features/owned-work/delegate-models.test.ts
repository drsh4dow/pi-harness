import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { callerOf, continued, delegate, runtime, started } from "./brief.fixture.ts";
import { modelKeyOf } from "./models.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const registry = [
	on("ultra-a", opus.id),
	on("ultra-b", opus.id),
	on("ent", opus.id),
	on("openai", "gpt-6.1-sol"),
	on("opencode-go", "glm-5.3-flash"),
];

type DelegateCall = Parameters<typeof delegate.execute>[1];

const calledFrom = (parent: Model<Api>, call: DelegateCall) => {
	const caller = { ...callerOf(() => registry), model: parent };

	return Effect.map(
		Effect.promise(() => delegate.execute("call", call, undefined, undefined, caller)),
		({ isError, details }) => {
			continued.splice(0);

			return { isError, details, started: Arr.map(started.splice(0), ({ brief }) => modelKeyOf(brief.model)) };
		},
	);
};

const relaunched = (model: string) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" },
	started: [model],
});

const calls = [
	{
		title: "continuing an openai/gpt-6.1-sol delegate from an ent parent starts on it",
		parent: on("ent", opus.id),
		call: { continues: "delegate-3" },
		expect: relaunched("openai/gpt-6.1-sol"),
	},
	{
		title: "continuing an ultra-a/claude-opus-5-5 delegate from an ultra-b parent starts on it",
		parent: on("ultra-b", opus.id),
		call: { continues: "delegate-2" },
		expect: relaunched("ultra-a/claude-opus-5-5"),
	},
];

test.each(calls)("a delegate call $title", ({ parent, call, expect: expected }) =>
	runtime.runPromise(
		Effect.map(calledFrom(parent, call), (got) => {
			expect(got).toEqual(expected);
		}),
	),
);
