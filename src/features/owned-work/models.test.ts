import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { fakeAgy, spawnerAs } from "#devtools/testing/index.ts";
import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { modelKeyOf, modelOf } from "./models.ts";
import { BadDelegate } from "./work.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-6");

const onAccount = (provider: string, id = opus.id) => ({ ...opus, provider, id });

const weekly = (percent: number) => [{ name: "weekly", percent, resetsAt: Option.none() }];

const meters = Layer.mock(ClaudeUsage)({
	plan: () => Effect.succeed({ windows: weekly(90), spend: Option.none() }),
	probe: () => Effect.succeed(weekly(10)),
});

const hostWith = (agy: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>) =>
	meters.pipe(Layer.merge(Layer.provideMerge(sourceStampLayer, NodeServices.layer)), Layer.merge(agy), piHost);

const agyMissing = spawnerAs((command) =>
	command.command === "agy" ? ChildProcess.make(`${import.meta.dirname}/no-such-agy`, command.args) : command,
);

const host = hostWith(fakeAgy("ready"));

const registered = [
	onAccount("ultra-a"),
	onAccount("ultra-b"),
	onAccount("ultra-a", "claude-fable-5-2"),
	onAccount("ultra-b", "claude-fable-5-2"),
	onAccount("ent"),
	onAccount("openai-codex", "gpt-6.3-astra"),
	onAccount("openai", "gpt-6.3-astra"),
	onAccount("google", "gemini-4-neon"),
	onAccount("proxy", "openai/x"),
	onAccount("proxy/openai", "x"),
	onAccount("google-ai-ultra", "gemini-4-neon"),
	onAccount("antigravity", "claude-opus-5-6"),
	onAccount("antigravity", "gemini-4-neon"),
];

const modelRegistry = {
	getAll: () => registered,
	getApiKeyForProvider: (provider: string) => Promise.resolve(provider),
	hasConfiguredAuth: () => true,
};

interface Start {
	readonly parent: string;
	readonly parentId?: string;
	readonly name: string;
	readonly starts: string;
}

const startsUnder =
	(agy: ReturnType<typeof hostWith>) =>
	({ parent, parentId = opus.id, name, starts }: Start) => {
		const caller = { model: onAccount(parent, parentId), cwd: "/", modelRegistry };
		const placed = modelOf(caller, name);

		return agy.run(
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
	{ parent: "ultra-a", name: "opus", starts: "ultra-b/claude-opus-5-6" },
	{ parent: "ultra-a", name: "fable", starts: "ultra-b/claude-fable-5-2" },
	{
		parent: "ultra-a",
		name: "ent/claude-fable-5-2",
		starts: "refused: model ent/claude-fable-5-2 is not in the model registry",
	},
	{ parent: "ultra-a", name: "ultra-a/claude-opus-5-6", starts: "ultra-a/claude-opus-5-6" },
	{ parent: "google-ai-ultra", name: "opus", starts: "ultra-b/claude-opus-5-6" },
	{
		parent: "ultra-a",
		name: "proxy/openai/x",
		starts:
			"refused: The model `proxy/openai/x` matches more than one model in the registry, so it names no one provider: provider `proxy` id `openai/x`, provider `proxy/openai` id `x`",
	},
] as const)("a delegate of a $parent parent named $name starts on $starts", startsUnder(host));

const astra = { parentId: "gpt-6.3-astra" };

test.each([
	{ parent: "ultra-a", name: "astra", starts: "openai-codex/gpt-6.3-astra" },
	{ ...astra, parent: "openai-codex", name: "astra", starts: "openai-codex/gpt-6.3-astra" },
	{ ...astra, parent: "openai", name: "astra", starts: "openai/gpt-6.3-astra" },
	{ ...astra, parent: "openai-codex", name: "opus", starts: "ultra-b/claude-opus-5-6" },
	{ ...astra, parent: "openai-codex", name: "neon", starts: "antigravity/gemini-4-neon" },
] as const)("$parent can use a compatible local provider for $name: $starts", startsUnder(host));

test.each(["lead", "architect", "code", "mechanical"])(
	"a delegate named the retired alias %s is refused with BadDelegate listing the aliases",
	(name) =>
		startsUnder(host)({
			parent: "ultra-a",
			name,
			starts: `refused: ${name} is not an alias: name a \`provider/id\` or an alias: \`astra\` (openai-codex/gpt-6.3-astra), \`neon\` (antigravity/gemini-4-neon), \`opus\` (ultra-a/claude-opus-5-6), \`fable\` (ultra-a/claude-fable-5-2)`,
		}),
);

const gemini = { parent: "google", parentId: "gemini-4-neon" };

test.each([
	{ parent: "ultra-a", name: "neon", starts: "antigravity/gemini-4-neon" },
	{ parent: "google-ai-ultra", name: "neon", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, name: "neon", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", name: "google-ai-ultra/gemini-4-neon", starts: "google-ai-ultra/gemini-4-neon" },
	{ parent: "ultra-a", name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
	{
		parent: "ultra-a",
		name: "antigravity/gemini-3-pro",
		starts:
			"refused: model antigravity/gemini-3-pro runs on agy, which runs only antigravity/gemini-4-neon: name it, `neon` or another model",
	},
] as const)("$parent routes $name to $starts without redirecting direct Neon through agy", startsUnder(host));

const agyRoot = { parent: "antigravity", parentId: "gemini-4-neon" };

test.each([
	{ ...agyRoot, name: "fable", starts: "ultra-b/claude-fable-5-2" },
	{ ...agyRoot, name: "opus", starts: "ultra-b/claude-opus-5-6" },
	{ ...agyRoot, name: "astra", starts: "openai-codex/gpt-6.3-astra" },
	{ ...agyRoot, name: "neon", starts: "antigravity/gemini-4-neon" },
	{ ...agyRoot, name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
] as const)("an agy parent starts $name on $starts", startsUnder(host));

test.each([
	{
		name: "neon",
		starts:
			"refused: a delegate on model antigravity/gemini-4-neon, which the alias neon names, runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{
		name: "antigravity/gemini-4-neon",
		starts:
			"refused: a delegate on model antigravity/gemini-4-neon runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{ name: "google-ai-ultra/gemini-4-neon", starts: "google-ai-ultra/gemini-4-neon" },
	{ name: "opus", starts: "ultra-b/claude-opus-5-6" },
	{ name: "astra", starts: "openai-codex/gpt-6.3-astra" },
	{ name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
] as const)("only agy needs a preflight: $name with agy logged out gives $starts", (row) =>
	startsUnder(hostWith(fakeAgy("logged out")))({ parent: "ultra-a", ...row }),
);

test("a delegate placed on a provider that has no login is refused with BadDelegate naming that provider", () => {
	const caller = {
		model: onAccount("ent"),
		cwd: "/",
		modelRegistry: {
			...modelRegistry,
			getApiKeyForProvider: (provider: string) =>
				Promise.resolve(provider === "openai-codex" ? undefined : provider),
			hasConfiguredAuth: ({ provider }: Model<Api>) => provider !== "openai-codex",
		},
	};

	const placed = modelOf(caller, "astra");

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai-codex/gpt-6.3-astra, which the alias astra names, has no login on this machine, so its delegate could not start: log in to openai-codex or name another model",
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
			getAll: () => [...registered, onAccount("OpenAI-Codex", "gpt-6.3-astra")],
		},
	};

	const placed = modelOf(caller, "astra");

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai-codex/gpt-6.3-astra, which the alias astra names, runs on provider openai-codex, but the model registry also holds provider OpenAI-Codex, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model",
			);
		}),
	);
});

test("with agy missing, a neon worker is refused with BadDelegate naming the failed start of agy", () => {
	const caller = { model: onAccount("ultra-a"), cwd: "/", modelRegistry };
	const placed = modelOf(caller, "neon");

	return hostWith(agyMissing).run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toContain("runs on agy, which could not start: NotFound: ChildProcess.spawn (");
		}),
	);
});
