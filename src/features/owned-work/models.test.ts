import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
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
	onAccount("openai-codex", "gpt-6.3-astra"),
	onAccount("openai", "gpt-6.3-astra"),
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

const astra = { parentId: "gpt-6.3-astra" };

test.each([
	{ parent: "ultra-a", role: "owner", name: "architect", starts: "openai-codex/gpt-6.3-astra" },
	{ parent: "ultra-a", role: "leaf", name: "architect", starts: "openai-codex/gpt-6.3-astra" },
	{ ...astra, parent: "openai-codex", role: "owner", name: "architect", starts: "openai-codex/gpt-6.3-astra" },
	{ ...astra, parent: "openai", role: "owner", name: "architect", starts: "openai/gpt-6.3-astra" },
	{ ...astra, parent: "openai-codex", role: "leaf", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ ...astra, parent: "openai-codex", role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{ ...astra, parent: "openai-codex", role: "leaf", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ ...astra, parent: "openai-codex", role: "owner", name: "lead", starts: "antigravity/gemini-4-neon" },
] as const)(
	"a $role of a $parent parent named $name starts on $starts, as an alias keeps the parent's provider only when it serves the alias's model",
	startsUnder(host),
);

test.each(["refine", "review", "escalate", "advisory"])(
	"a delegate named the retired alias %s is refused with BadDelegate listing the aliases",
	(name) =>
		startsUnder(host)({
			parent: "ultra-a",
			role: "leaf",
			name,
			starts: `refused: ${name} is not an alias: name an alias (\`lead\`, \`architect\`, \`code\`, \`mechanical\`) or a \`provider/id\`, your own included`,
		}),
);

test("the panel seats lead, architect and code, and from an ultra-a leaf each starts on another family", () =>
	host.run(
		Effect.gen(function* () {
			const caller = { model: onAccount("ultra-a"), cwd: "/", modelRegistry };

			const seats = yield* Effect.forEach(modelTable.panel, (seat) =>
				Effect.map(modelOf(caller, modelTable, { name: modelNameOf(seat), role: "leaf" }), modelKeyOf),
			);

			expect(Arr.zip(modelTable.panel, seats)).toEqual([
				["lead", "antigravity/gemini-4-neon"],
				["architect", "openai-codex/gpt-6.3-astra"],
				["code", "ultra-b/claude-opus-5-5"],
			]);
		}),
	));

const gemini = { parent: "google", parentId: "gemini-4-neon" };

test.each([
	{ parent: "ultra-a", role: "leaf", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ parent: "google-ai-ultra", role: "leaf", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, role: "leaf", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", role: "leaf", name: "google-ai-ultra/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", role: "leaf", name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, role: "leaf", name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
	{ parent: "ultra-a", role: "owner", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ ...gemini, role: "owner", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ parent: "ultra-a", role: "owner", name: "google-ai-ultra/gemini-4-neon", starts: "google-ai-ultra/gemini-4-neon" },
	{ parent: "ultra-a", role: "owner", name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
	{
		parent: "ultra-a",
		role: "owner",
		name: "antigravity/gemini-3-pro",
		starts:
			"refused: model antigravity/gemini-3-pro runs on agy, which runs only antigravity/gemini-4-neon: name it, `lead` or another model",
	},
	{
		parent: "ultra-a",
		role: "leaf",
		name: "antigravity/gemini-3-pro",
		starts:
			"refused: model antigravity/gemini-3-pro runs on agy, which runs only antigravity/gemini-4-neon: name it, `lead` or another model",
	},
] as const)(
	"a $role of a $parent parent named $name starts on $starts, since agy runs only gemini-4-neon, a lead delegate runs there whatever its parent, and a spelled google-ai-ultra owner stays direct",
	startsUnder(host),
);

const agyRoot = { parent: "antigravity", parentId: "gemini-4-neon" };

test.each([
	{ ...agyRoot, role: "owner", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "leaf", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{ ...agyRoot, role: "owner", name: "architect", starts: "openai-codex/gpt-6.3-astra" },
	{ ...agyRoot, role: "leaf", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ ...agyRoot, role: "owner", name: "lead", starts: "antigravity/gemini-4-neon" },
	{ ...agyRoot, role: "owner", name: "antigravity/gemini-4-neon", starts: "antigravity/gemini-4-neon" },
] as const)(
	"a $role of an antigravity root named $name starts on $starts, since only lead runs on agy and no other alias inherits the antigravity provider",
	startsUnder(host),
);

test.each([
	{
		role: "leaf",
		name: "lead",
		starts:
			"refused: a delegate on model antigravity/gemini-4-neon, which the alias lead names, runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{
		role: "owner",
		name: "lead",
		starts:
			"refused: a delegate on model antigravity/gemini-4-neon, which the alias lead names, runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{
		role: "leaf",
		name: "antigravity/gemini-4-neon",
		starts:
			"refused: a delegate on model antigravity/gemini-4-neon runs on agy, which could not start: agy usage answered ERROR: You are not logged in.: install agy and log in, or name another model",
	},
	{ role: "owner", name: "google-ai-ultra/gemini-4-neon", starts: "google-ai-ultra/gemini-4-neon" },
	{ role: "leaf", name: "code", starts: "ultra-b/claude-opus-5-5" },
	{ role: "leaf", name: "mechanical", starts: "ultra-b/claude-opus-5-5" },
	{ role: "leaf", name: "architect", starts: "openai-codex/gpt-6.3-astra" },
	{ role: "leaf", name: "google/gemini-4-neon", starts: "google/gemini-4-neon" },
] as const)(
	"with agy logged out, a $role named $name starts on $starts, as only a delegate on agy checks agy first",
	(row) => startsUnder(hostWith(fakeAgy("logged out")))({ parent: "ultra-a", ...row }),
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

	const placed = modelOf(caller, modelTable, { name: modelNameOf("architect"), role: "owner" });

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai-codex/gpt-6.3-astra, which the alias architect names, has no login on this machine, so its delegate could not start: log in to openai-codex or name another model",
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

	const placed = modelOf(caller, modelTable, { name: modelNameOf("architect"), role: "leaf" });

	return host.run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai-codex/gpt-6.3-astra, which the alias architect names, runs on provider openai-codex, but the model registry also holds provider OpenAI-Codex, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model",
			);
		}),
	);
});

test("with agy missing, a lead leaf is refused with BadDelegate naming the failed start of agy", () => {
	const caller = { model: onAccount("ultra-a"), cwd: "/", modelRegistry };
	const placed = modelOf(caller, modelTable, { name: modelNameOf("lead"), role: "leaf" });

	return hostWith(agyMissing).run(
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(placed);

			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toContain("runs on agy, which could not start: NotFound: ChildProcess.spawn (");
		}),
	);
});
