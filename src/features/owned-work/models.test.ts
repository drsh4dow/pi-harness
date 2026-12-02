import { expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";

import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { LineageStanding } from "#src/features/phi/index.ts";
import { modelKeyOf, modelNameOf, modelOf, modelTable } from "./models.ts";
import { BadDelegate } from "./work.ts";

const arena = Bun.file(new URL("../../../agent/skills/arena/SKILL.md", import.meta.url));

test("the extra runner the arena names is a table alias outside the panel", () =>
	Effect.runPromise(
		Effect.map(
			Effect.promise(() => arena.text()),
			(text) => {
				const extra = /plus one on `(?<alias>[^`]+)`/u.exec(text)?.groups?.["alias"];

				expect(extra).toBe("divergent");
				expect(Rec.keys(modelTable.aliases)).toContain("divergent");
				expect(modelTable.panel).not.toContain("divergent");
			},
		),
	));

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const onAccount = (provider: string, id = opus.id) => ({ ...opus, provider, id });

const weekly = (percent: number) => [{ name: "weekly", percent, resetsAt: Option.none() }];

const meters = Layer.mock(ClaudeUsage)({
	plan: () => Effect.succeed({ windows: weekly(90), spend: Option.none() }),
	probe: () => Effect.succeed(weekly(10)),
});

const host = piHost(meters);

const registered = [
	onAccount("ultra-a"),
	onAccount("ultra-b"),
	onAccount("ent"),
	onAccount("ultra-a", "claude-fable-5-2"),
	onAccount("ultra-b", "claude-fable-5-2"),
	onAccount("openai", "gpt-6.1-sol"),
	onAccount("opencode-go", "glm-5.3-flash"),
	onAccount("proxy", "openai/x"),
	onAccount("proxy/openai", "x"),
];

const modelRegistry = {
	getAll: () => registered,
	getApiKeyForProvider: (provider: string) => Promise.resolve(provider),
	hasConfiguredAuth: () => true,
};

const startsOn = ({ parent, name, starts }: { parent: string; name: string; starts: string }) => {
	const caller = { model: onAccount(parent), cwd: "/", modelRegistry, sessionManager: SessionManager.inMemory("/") };
	const placed = Effect.provideService(modelOf(caller, modelTable, modelNameOf(name)), LineageStanding, "open");

	return host.run(
		Effect.match(placed, {
			onFailure: ({ why }) => {
				expect(`refused: ${why}`).toBe(starts);
			},
			onSuccess: ({ model }) => {
				expect(modelKeyOf(model)).toBe(starts);
			},
		}),
	);
};

test.each([
	{ parent: "ultra-a", name: "judgment", starts: "ultra-b/claude-opus-5-5" },
	{ parent: "ultra-a", name: "ultra-a/claude-opus-5-5", starts: "ultra-a/claude-opus-5-5" },
	{ parent: "ent", name: "judgment", starts: "ent/claude-opus-5-5" },
	{ parent: "ent", name: "fable", starts: "ultra-b/claude-fable-5-2" },
	{ parent: "ent", name: "divergent", starts: "opencode-go/glm-5.3-flash" },
	{ parent: "ent", name: "investigator", starts: "openai/gpt-6.1-sol" },
	{ parent: "openai", name: "judgment", starts: "ultra-b/claude-opus-5-5" },
	{ parent: "openai", name: "fable", starts: "ultra-b/claude-fable-5-2" },
	{ parent: "openai", name: "divergent", starts: "opencode-go/glm-5.3-flash" },
	{ parent: "ultra-a", name: "fable", starts: "ultra-b/claude-fable-5-2" },
	{ parent: "ultra-a", name: "divergent", starts: "opencode-go/glm-5.3-flash" },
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
		sessionManager: SessionManager.inMemory("/"),
	};

	const placed = Effect.provideService(
		modelOf(caller, modelTable, modelNameOf("investigator")),
		LineageStanding,
		"held",
	);

	return host.run(
		Effect.map(Effect.flip(placed), (refusal) => {
			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai/gpt-6.1-sol has no login on this machine, so its delegate could not start: log in to openai or name another model",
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
			getAll: () => [...registered, onAccount("OpenAI", "gpt-6.1-sol")],
		},
		sessionManager: SessionManager.inMemory("/"),
	};

	const placed = Effect.provideService(
		modelOf(caller, modelTable, modelNameOf("investigator")),
		LineageStanding,
		"held",
	);

	return host.run(
		Effect.map(Effect.flip(placed), (refusal) => {
			expect(refusal).toBeInstanceOf(BadDelegate);
			expect(refusal.why).toBe(
				"model openai/gpt-6.1-sol runs on provider openai, but the model registry also holds provider OpenAI, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model",
			);
		}),
	);
});
