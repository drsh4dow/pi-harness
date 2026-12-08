import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { aliasThinking, modelKeyOf, modelNameOf, modelOf, modelTable } from "./models.ts";
import { BadDelegate } from "./work.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const onAccount = (provider: string, id = opus.id) => ({ ...opus, provider, id });

const weekly = (percent: number) => [{ name: "weekly", percent, resetsAt: Option.none() }];

const meters = Layer.mock(ClaudeUsage)({
	plan: () => Effect.succeed({ windows: weekly(90), spend: Option.none() }),
	probe: () => Effect.succeed(weekly(10)),
});

const host = piHost(Layer.merge(meters, Layer.provideMerge(sourceStampLayer, NodeServices.layer)));

const registered = [
	onAccount("ultra-a"),
	onAccount("ultra-b"),
	onAccount("ent"),
	onAccount("ultra-a", "claude-fable-5-2"),
	onAccount("ultra-b", "claude-fable-5-2"),
	onAccount("openai", "gpt-6.2-sol"),
	onAccount("google", "gemini-4-neon"),
	onAccount("proxy", "openai/x"),
	onAccount("proxy/openai", "x"),
];

const modelRegistry = {
	getAll: () => registered,
	getApiKeyForProvider: (provider: string) => Promise.resolve(provider),
	hasConfiguredAuth: () => true,
};

const startsOn = ({ parent, name, starts }: { parent: string; name: string; starts: string }) => {
	const caller = { model: onAccount(parent), cwd: "/", modelRegistry };
	const placed = modelOf(caller, modelTable, modelNameOf(name));

	return host.run(
		Effect.match(placed, {
			onFailure: ({ why }) => {
				expect(`refused: ${why}`).toBe(starts);
			},
			onSuccess: (model) => {
				expect(modelKeyOf(model)).toBe(starts);
			},
		}),
	);
};

test.each([
	{ parent: "ultra-a", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ parent: "ultra-a", name: "ultra-a/claude-opus-5-5", starts: "ultra-a/claude-opus-5-5" },
	{
		parent: "ultra-a",
		name: "proxy/openai/x",
		starts:
			"refused: The model `proxy/openai/x` matches more than one model in the registry, so it names no one provider: provider `proxy` id `openai/x`, provider `proxy/openai` id `x`",
	},
])("a delegate of a $parent parent named $name starts on $starts", startsOn);

test("a delegate placed on a provider that has no login is refused with BadDelegate naming that provider", () => {
	const caller = {
		model: onAccount("ent"),
		cwd: "/",
		modelRegistry: {
			...modelRegistry,
			getApiKeyForProvider: (provider: string) => Promise.resolve(provider === "openai" ? undefined : provider),
			hasConfiguredAuth: ({ provider }: Model<Api>) => provider !== "openai",
		},
	};

	const placed = modelOf(caller, modelTable, modelNameOf("advisory"));

	return host.run(
		Effect.map(Effect.flip(placed), (refusal) => {
			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai/gpt-6.2-sol, which the alias advisory names, has no login on this machine, so its delegate could not start: log in to openai or name another model",
			);
		}),
	);
});

test("a delegate placed on a provider whose id another registry provider repeats in other case is refused with BadDelegate naming both", () => {
	const caller = {
		model: onAccount("ent"),
		cwd: "/",
		modelRegistry: {
			...modelRegistry,
			getAll: () => [...registered, onAccount("OpenAI", "gpt-6.2-sol")],
		},
	};

	const placed = modelOf(caller, modelTable, modelNameOf("advisory"));

	return host.run(
		Effect.map(Effect.flip(placed), (refusal) => {
			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai/gpt-6.2-sol, which the alias advisory names, runs on provider openai, but the model registry also holds provider OpenAI, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model",
			);
		}),
	);
});

test.each(["default", "gemini-4-neon"])(
	"a delegate on the agy root's provider as antigravity/%s is refused with BadDelegate pointing at the alias review",
	(id) => {
		const name = `antigravity/${id}`;

		const caller = {
			model: onAccount("ent"),
			cwd: "/",
			modelRegistry: { ...modelRegistry, getAll: () => [...registered, onAccount("antigravity", id)] },
		};

		const placed = modelOf(caller, modelTable, modelNameOf(name));

		return host.run(
			Effect.map(Effect.flip(placed), (refusal) => {
				expect(refusal).toBeInstanceOf(BadDelegate);
				expect(refusal.why).toBe(
					`model ${name} runs on provider antigravity, which only the agy root loads, so its delegate could not start: name the alias review for a Gemini delegate, or name another model`,
				);
			}),
		);
	},
);

test("the table gives the alias mechanical the thinking level medium", () => {
	expect(aliasThinking(modelTable, modelNameOf("mechanical"))).toEqual(Option.some("medium"));
});

test("the table gives the alias review the thinking level xhigh", () => {
	expect(aliasThinking(modelTable, modelNameOf("review"))).toEqual(Option.some("xhigh"));
});
