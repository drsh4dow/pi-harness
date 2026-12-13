import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { fakeAgy } from "#devtools/testing/index.ts";
import type { VerdictResult } from "#src/client/github/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { callerOf, delegate, runtime, services, started } from "#src/features/owned-work/brief.fixture.ts";
import { modelKeyOf, modelTable } from "#src/features/owned-work/models.ts";
import { Tools } from "#src/features/owned-work/session/index.ts";
import { lastLineVerdict } from "./review.ts";

const lines: ReadonlyArray<readonly [string, string, Option.Option<VerdictResult>]> = [
	["a pass", "Checked.\n\nVERDICT: PASS", Option.some("pass")],
	["a pass with notes", "VERDICT: PASS+NOTES", Option.some("pass+notes")],
	["a fail followed by blank lines", "VERDICT: FAIL\n\n  \n", Option.some("fail")],
	["an incomplete review", "VERDICT: INCOMPLETE", Option.some("incomplete")],
	["a bold line in lower case", "**VERDICT: pass**", Option.some("pass")],
	["a later verdict line over an earlier one", "VERDICT: FAIL\nVERDICT: PASS", Option.some("pass")],
	["a verdict line with text after it", "VERDICT: PASS\n\nThen the build broke.", Option.none()],
	["a verdict in prose", "The verdict is pass.", Option.none()],
	["a word outside the four", "VERDICT: MAYBE", Option.none()],
	["an empty answer", "", Option.none()],
];

test.each(lines)("the verdict line of %s", (_name, text, expected) => {
	expect(lastLineVerdict(text)).toEqual(expected);
});

const call = { name: "verify", message: "Review it.", goal: "Cap the retries.", model: "quick", reviews: "7" };

const execute = (roleOf: { readonly role: "owner"; readonly design: string } | { readonly role: "leaf" }) =>
	Effect.gen(function* () {
		const { isError, details } = yield* Effect.promise(() =>
			delegate.execute("call", { ...call, ...roleOf }, undefined, undefined, callerOf()),
		);

		return { isError, details, reviews: Arr.map(started.splice(0), ({ brief }) => brief.review) };
	});

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const registry = [
	on("ultra-a", opus.id),
	on("openai-codex", "gpt-6.3-astra"),
	on("openrouter", "openai/gpt-6.3-astra"),
	on("openai-codex", "gpt-6.3-astra:batch"),
	on("openai-codex", "gpt-6.3-astra-fast"),
	on("bedrock", "global.openai.gpt-6.3-astra"),
];

const agyReady = services.pipe(Layer.merge(fakeAgy("ready")), piHost);

const onTable = Tools.delegate(agyReady, ["owner", "leaf"], { dir: "/d" }, modelTable, Option.none());

const leafOn = (model: string, reviews: { readonly reviews?: string }) =>
	Effect.gen(function* () {
		const { name, message, goal } = call;
		const leaf = { name, message, goal, model, role: "leaf" as const, ...reviews };

		const { isError, details } = yield* Effect.promise(() =>
			onTable.execute(
				"call",
				leaf,
				undefined,
				undefined,
				callerOf(() => registry),
			),
		);

		const starts = Arr.map(started.splice(0), ({ brief }) => ({
			model: modelKeyOf(brief.model),
			verifies: brief.review !== undefined,
		}));

		return { isError, details, started: starts };
	});

const astraKeys = [
	"openai-codex/gpt-6.3-astra",
	"openrouter/openai/gpt-6.3-astra",
	"openai-codex/gpt-6.3-astra:batch",
	"openai-codex/gpt-6.3-astra-fast",
	"bedrock/global.openai.gpt-6.3-astra",
];

test.each([
	{ model: "architect", key: "openai-codex/gpt-6.3-astra" },
	...Arr.map(astraKeys, (key) => ({ model: key, key })),
])(
	"a verifier on $model, which runs Astra, is refused with BadDelegate before its pull request is pinned",
	({ model, key }) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const got = yield* leafOn(model, { reviews: "404" });

				expect(got).toEqual({
					isError: true,
					details: {
						error: "BadDelegate",
						message: `\`reviews\` starts a verifier, and ${key} runs gpt-6.3-astra, which never reviews: name \`lead\` or \`code\``,
					},
					started: [],
				});
			}),
		),
);

test.each([
	{ name: "an architect leaf without reviews", model: "architect", reviews: {}, starts: "openai-codex/gpt-6.3-astra" },
	{ name: "a verifier on lead", model: "lead", reviews: { reviews: "7" }, starts: "antigravity/gemini-4-neon" },
	{ name: "a verifier on code", model: "code", reviews: { reviews: "7" }, starts: "ultra-a/claude-opus-5-5" },
])("$name starts on $starts", ({ model, reviews, starts }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* leafOn(model, reviews);

			expect(got).toMatchObject({
				isError: false,
				started: [{ model: starts, verifies: "reviews" in reviews }],
			});
		}),
	),
);

test("an owner call with reviews fails before anything spawns", () =>
	runtime.runPromise(
		Effect.gen(function* () {
			const got = yield* execute({ role: "owner", design: "yours" });

			expect(got).toEqual({
				isError: true,
				details: {
					error: "BadDelegate",
					message: "`reviews` starts a verifier, which is a leaf: name role `leaf`",
				},
				reviews: [],
			});
		}),
	));
