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

const registry = [on("ultra-a", opus.id), onGoogle, on("google-ai-ultra", "gemini-4-neon")];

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
			}));

			return { isError, details, started: starts };
		},
	);
};

interface Started {
	readonly role: "owner" | "leaf";
	readonly model: string;
	readonly thinking: string | undefined;
}

const handed = (start: Started) => ({
	isError: false,
	details: { ref: "delegate-1", kind: "delegate", next: "call wait, or end your turn and delegate-1 wakes you" },
	started: [start],
});

const fresh = { goal, name: "verifier", message: "Review it." };

test.each([
	{
		name: "a review leaf of a parent on google starts on antigravity at the alias's xhigh",
		call: { ...fresh, role: "leaf", model: "review" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "xhigh" },
	},
	{
		name: "a leaf on a spelled google-ai-ultra/gemini-4-neon starts on antigravity at high",
		call: { ...fresh, role: "leaf", model: "google-ai-ultra/gemini-4-neon" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: "high" },
	},
	{
		name: "a continued leaf that ran on antigravity starts there again, as a leaf",
		call: { continues: "delegate-3" },
		starts: { role: "leaf", model: "antigravity/gemini-4-neon", thinking: undefined },
	},
	{
		name: "a continued owner that ran on google-ai-ultra/gemini-4-neon stays on it, as an owner",
		call: { continues: "delegate-4" },
		starts: { role: "owner", model: "google-ai-ultra/gemini-4-neon", thinking: undefined },
	},
] as const)("$name", ({ call, starts }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("ready", call);

			expect(got).toEqual(handed(starts));
		}),
	),
);

test("a continued antigravity leaf checks agy again, and is refused with BadDelegate while agy is logged out", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* calledWith("logged out", { continues: "delegate-3" });

			expect(got).toEqual({
				isError: true,
				details: {
					error: "BadDelegate",
					message:
						"a leaf on model antigravity/gemini-4-neon runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
				},
				started: [],
			});
		}),
	));
