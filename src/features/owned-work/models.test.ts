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
import { modelKeyOf, modelNameOf, modelOf, modelTable } from "./models.ts";
import { BadDelegate } from "./work.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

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
	onAccount("ent"),
	onAccount("ultra-a", "claude-fable-5-2"),
	onAccount("ultra-b", "claude-fable-5-2"),
	onAccount("openai", "gpt-6.2-sol"),
	onAccount("google", "gemini-4-neon"),
	onAccount("proxy", "openai/x"),
	onAccount("proxy/openai", "x"),
	onAccount("google-ai-ultra", "gemini-4-neon"),
	onAccount("antigravity", "claude-opus-5-5"),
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
	readonly role: "owner" | "leaf";
	readonly name: string;
	readonly starts: string;
}

const startsUnder =
	(agy: ReturnType<typeof hostWith>) =>
	({ parent, parentId = opus.id, role, name, starts }: Start) => {
		const caller = { model: onAccount(parent, parentId), cwd: "/", modelRegistry };
		const placed = modelOf(caller, modelTable, { name: modelNameOf(name), role });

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
	{ parent: "ultra-a", role: "owner", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ parent: "ultra-a", role: "leaf", name: "ultra-a/claude-opus-5-5", starts: "ultra-a/claude-opus-5-5" },
	{ parent: "google-ai-ultra", role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{
		parent: "ultra-a",
		role: "leaf",
		name: "proxy/openai/x",
		starts:
			"refused: The model `proxy/openai/x` matches more than one model in the registry, so it names no one provider: provider `proxy` id `openai/x`, provider `proxy/openai` id `x`",
	},
] as const)("a delegate of a $parent parent named $name starts on $starts", startsUnder(host));

const gemini = { parent: "google", parentId: "gemini-4-neon" };

test.each([
	{ parent: "ultra-a", role: "leaf", name: "review", starts: "antigravity/gemini-4-neon" },
	{ parent: "google-ai-ultra", role: "leaf", name: "review", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, role: "leaf", name: "review", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", role: "leaf", name: "google-ai-ultra/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", role: "leaf", name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, role: "leaf", name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
	{ parent: "ultra-a", role: "owner", name: "review", starts: "google-ai-ultra/gemini-4-neon" },
	{ ...gemini, role: "owner", name: "review", starts: "google/gemini-4-neon" },
	{ parent: "ultra-a", role: "owner", name: "google-ai-ultra/gemini-4-neon", starts: "google-ai-ultra/gemini-4-neon" },
	{
		parent: "ultra-a",
		role: "owner",
		name: "antigravity/gemini-4-neon",
		starts:
			"refused: model antigravity/gemini-4-neon runs on agy, which runs leaves only: name `review` or `google-ai-ultra/gemini-4-neon` for an owner",
	},
	{
		parent: "ultra-a",
		role: "owner",
		name: "antigravity/gemini-3-pro",
		starts:
			"refused: model antigravity/gemini-3-pro runs on agy, which runs leaves only: name `review` or `google-ai-ultra/gemini-4-neon` for an owner",
	},
	{
		parent: "ultra-a",
		role: "leaf",
		name: "antigravity/gemini-3-pro",
		starts:
			"refused: model antigravity/gemini-3-pro runs on agy, which runs only antigravity/gemini-4-neon: name it, `review` or another model",
	},
] as const)(
	"a $role of a $parent parent named $name starts on $starts, since agy runs gemini-4-neon leaves only",
	startsUnder(host),
);

const agyRoot = { parent: "antigravity", parentId: "gemini-4-neon" };

const ownerOnAgy =
	"refused: model antigravity/gemini-4-neon runs on agy, which runs leaves only: name `review` or `google-ai-ultra/gemini-4-neon` for an owner";

test.each([
	{ ...agyRoot, role: "owner", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "leaf", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "leaf", name: "review", starts: "antigravity/gemini-4-neon" },
	{ ...agyRoot, role: "owner", name: "review", starts: "google-ai-ultra/gemini-4-neon" },
	{ ...agyRoot, role: "owner", name: "antigravity/gemini-4-neon", starts: ownerOnAgy },
] as const)(
	"a $role of an antigravity root named $name starts on $starts, since an alias never inherits the antigravity provider",
	startsUnder(host),
);

test.each([
	{
		role: "leaf",
		name: "review",
		starts:
			"refused: a leaf on model google-ai-ultra/gemini-4-neon, which the alias review names, runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{
		role: "leaf",
		name: "antigravity/gemini-4-neon",
		starts:
			"refused: a leaf on model antigravity/gemini-4-neon runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{ role: "owner", name: "review", starts: "google-ai-ultra/gemini-4-neon" },
	{ role: "leaf", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{ role: "leaf", name: "escalate", starts: "ultra-b/claude-fable-5-2" },
	{ role: "leaf", name: "advisory", starts: "openai/gpt-6.2-sol" },
	{ role: "leaf", name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
] as const)(
	"with agy logged out, a $role named $name starts on $starts, as only a leaf on agy checks agy first",
	(row) => startsUnder(hostWith(fakeAgy("logged out")))({ parent: "ultra-a", ...row }),
);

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

	const placed = modelOf(caller, modelTable, { name: modelNameOf("advisory"), role: "leaf" });

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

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

	const placed = modelOf(caller, modelTable, { name: modelNameOf("advisory"), role: "leaf" });

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai/gpt-6.2-sol, which the alias advisory names, runs on provider openai, but the model registry also holds provider OpenAI, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model",
			);
		}),
	);
});

test("with agy missing, a review leaf is refused with BadDelegate naming the failed start of agy", () => {
	const caller = { model: onAccount("ultra-a"), cwd: "/", modelRegistry };
	const placed = modelOf(caller, modelTable, { name: modelNameOf("review"), role: "leaf" });

	return hostWith(agyMissing).run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toContain("runs on agy, which could not start: NotFound: ChildProcess.spawn (");
		}),
	);
});
