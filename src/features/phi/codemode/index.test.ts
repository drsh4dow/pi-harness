import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Effect from "effect/Effect";

import { guardCodemode } from "./index.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const phiModel = (id: string) => ({ ...opus, provider: "phi", id });

const phiAuto = phiModel("auto");

const onAccount = (provider: string) => ({ ...opus, provider });

const codemode = (code: string) => ({
	type: "tool_call" as const,
	toolCallId: "call-1",
	toolName: "codemode",
	input: { code },
});

const blocked = [
	{ name: "a script that calls models", code: "await models.classify(m, c)" },
	{ name: String.raw`an escaped \u006dodels`, code: String.raw`const m = this["\u006dodels"]` },
	{ name: String.raw`a braced \u{67}lobalThis`, code: String.raw`\u{67}lobalThis.x` },
	{ name: "a dynamic import", code: 'const m = await import ("x")' },
];

const guardedInPhiAuto = (code: string): ReturnType<typeof guardCodemode> =>
	guardCodemode({ event: codemode(code), ctx: { model: phiAuto } });

test.each(blocked)("the codemode guard in a phi/auto session: $name is blocked", ({ code }) =>
	Effect.runPromise(
		Effect.map(
			Effect.promise(() => guardedInPhiAuto(code)),
			(result) => {
				expect(result?.block).toBe(true);
			},
		),
	),
);

test("the codemode guard in a phi/auto session: a script that only calls tools is allowed", () =>
	Effect.runPromise(
		Effect.map(
			Effect.promise(() => guardedInPhiAuto('await tools.read({ path: "a.ts" })')),
			(result) => {
				expect(result).toBeUndefined();
			},
		),
	));

const scriptIn = (model: ReturnType<typeof phiModel>) =>
	Effect.promise(() => guardCodemode({ event: codemode("models.x"), ctx: { model } }));

const sessions = Effect.all(
	[
		scriptIn(phiModel("claude-fable-5-2")),
		scriptIn(phiModel("sealed")),
		scriptIn(onAccount("ent")),
		scriptIn(onAccount("openai")),
		scriptIn(onAccount("ultra-a")),
		scriptIn(onAccount("opencode-go")),
	],
	{ concurrency: 1 },
);

test("the codemode guard covers a phi/<id> and a phi/sealed session, and leaves a BAA-provider or open one alone", () =>
	Effect.runPromise(
		Effect.map(sessions, ([phiFable, phiSealed, ent, openai, ultraA, opencodeGo]) => {
			expect([phiFable?.block, phiSealed?.block]).toEqual([true, true]);
			expect([ent, openai, ultraA, opencodeGo]).toEqual([undefined, undefined, undefined, undefined]);
		}),
	));
