import { expect, test } from "bun:test";

import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";

import { piHost } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { LineageStanding } from "#src/features/phi/index.ts";
import { modelNameOf, modelOf, modelTable } from "./models.ts";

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

const modelRegistry = {
	getAll: () => [
		onAccount("ultra-a"),
		onAccount("ultra-b"),
		onAccount("ent"),
		onAccount("ultra-a", "claude-fable-5-2"),
		onAccount("ultra-b", "claude-fable-5-2"),
		onAccount("openai", "gpt-6.1-sol"),
		onAccount("opencode-go", "glm-5.3-flash"),
	],
	getApiKeyForProvider: (provider: string) => Promise.resolve(provider),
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
				expect(model).toBe(starts);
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
])("a delegate of a $parent parent named $name starts on $starts", startsOn);
