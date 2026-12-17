import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import {
	type Caller,
	body,
	callerOf,
	continued,
	delegate,
	reviewerCwd,
	runtime,
	shownOf,
	started,
} from "./brief.fixture.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const ultraA: Model<Api> = { ...opus, provider: "ultra-a" };

const ultraB: Model<Api> = { ...opus, provider: "ultra-b" };

const fable = getBuiltinModel("anthropic", "claude-fable-5-2");

const underUltraB: Caller = {
	...callerOf(() => [ultraA, ultraB, { ...fable, provider: "ultra-a" }, { ...fable, provider: "ultra-b" }]),
	model: ultraB,
};

const loggedOut: Caller = {
	...underUltraB,
	modelRegistry: { ...underUltraB.modelRegistry, hasConfiguredAuth: () => false },
};

type DelegateCall = Parameters<typeof delegate.execute>[1];

const calledFrom = (caller: Caller, call: DelegateCall) =>
	Effect.map(
		Effect.promise(() => delegate.execute("call", call, undefined, undefined, caller)),
		({ isError, details }) => {
			continued.splice(0);

			return { isError, details, started: Arr.map(started.splice(0), shownOf) };
		},
	);

const handle = { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" };

const refusal = (message: string) => ({ isError: true, details: { error: "BadDelegate", message }, started: [] });

test("resuming Fable keeps the original account and thinking instead of placing the alias again", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* calledFrom(underUltraB, { continues: "delegate-6" });

			expect(Arr.map(got.started, ({ model, thinking }) => ({ model, thinking }))).toEqual([
				{ model: "ultra-a/claude-fable-5-2", thinking: "high" },
			]);
		}),
	));

test("a continued worker keeps its exact model, thinking level, read-only tools, instructions and cwd, though its parent now runs another account", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* calledFrom(underUltraB, { continues: "delegate-2", message: "Check it again." });

			expect(got).toEqual({
				isError: false,
				details: handle,
				started: [
					{
						name: "reviewer",
						model: "ultra-a/claude-opus-5-5",
						thinking: "low",
						readOnly: true,
						instructions: { file: "/profiles/reviewer.md", text: body },
						cwd: reviewerCwd,
					},
				],
			});
		}),
	));

test.each([
	{
		name: "whose model left the registry",
		caller: underUltraB,
		continues: "delegate-5",
		why: "model anthropic/claude-retired is not in the model registry",
	},
	{
		name: "whose model lost its login",
		caller: loggedOut,
		continues: "delegate-2",
		why: "model ultra-a/claude-opus-5-5 has no login on this machine, so its delegate could not start: log in to ultra-a or name another model",
	},
])("a continued worker $name is refused before it starts, not moved to another model", ({ caller, continues, why }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* calledFrom(caller, { continues });

			expect(got).toEqual(refusal(why));
		}),
	),
);

test.each([
	{ name: "an explicit registry key", model: "ultra-a/claude-opus-5-5", starts: "ultra-a/claude-opus-5-5" },
	{ name: "the fable alias", model: "fable", starts: "ultra-b/claude-fable-5-2" },
	{ name: "the opus alias", model: "opus", starts: "ultra-b/claude-opus-5-5" },
])("$name from an ultra-b parent starts on $starts", ({ model, starts }) =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* calledFrom(underUltraB, { name: "m", message: "m", model });

			expect(Arr.map(got.started, (start) => start.model)).toEqual([starts]);
		}),
	),
);
