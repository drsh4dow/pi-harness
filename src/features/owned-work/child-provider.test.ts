import { afterAll, expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { ModelRuntime, resolveCliModel, resolveModelScopeWithDiagnostics } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { scratchFolder, valueAfter } from "#devtools/testing/index.ts";
import { PiCli, type StagedBrief, piCliLayer } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { sourceStampLayer } from "#src/client/source-stamp/index.ts";
import { modelNameOf, modelOf, modelTable } from "./models.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const onEnt = on("ent", opus.id);

const onUltra = on("ultra-a", opus.id);

const registry = [
	onEnt,
	onUltra,
	on("openai", "gpt-6.2-sol"),
	on("openai", "gpt-6.3-astra"),
	on("openai-codex", "gpt-6.3-astra"),
	on("openrouter", "openai/gpt-6.2-sol"),
	on("proxy/openai", "gpt-6.2-sol"),
	on("openrouter", "auto"),
	on("openrouter", "openrouter/auto"),
];

const staging = scratchFolder("child-provider-test");

const cli = piCliLayer(["/entrypoint.ts"]).pipe(Layer.merge(sourceStampLayer), Layer.provideMerge(NodeServices.layer));

const runtime = cli.pipe(Layer.merge(Layer.mock(ClaudeUsage)({})), ManagedRuntime.make);

const leafBrief: StagedBrief = {
	role: "leaf",
	goal: "Review the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

const modelFlagsOf = (argv: ReadonlyArray<string>) => ({
	...Option.match(valueAfter(argv, "--provider"), { onNone: () => ({}), onSome: (cliProvider) => ({ cliProvider }) }),
	...Option.match(valueAfter(argv, "--model"), { onNone: () => ({}), onSome: (cliModel) => ({ cliModel }) }),
});

const rootOnlyEnabledModels = ["antigravity/gemini-4-neon"];

const scopePatternsOf = (argv: ReadonlyArray<string>) =>
	Option.match(valueAfter(argv, "--models"), { onNone: () => rootOnlyEnabledModels, onSome: Str.split(",") });

const runtimeWith = (logins: ReadonlyArray<string>) =>
	Effect.map(
		Effect.promise(() =>
			ModelRuntime.create({
				authPath: `${staging}/auth.json`,
				modelsPath: `${staging}/models.json`,
				refreshOnCreate: false,
			}),
		),
		(models) =>
			Object.assign(models, {
				getModels: () => registry,
				hasConfiguredAuth: (provider: string) => Arr.contains(logins, provider),
				getAvailable: () => Promise.resolve(Arr.filter(registry, (model) => Arr.contains(logins, model.provider))),
			}),
	);

interface Row {
	readonly from: string;
	readonly parent: Model<Api>;
	readonly name: string;
	readonly logins: ReadonlyArray<string>;
	readonly provider: string;
	readonly id: string;
}

const childResolves = (row: Row) =>
	Effect.gen(function* () {
		const caller = {
			model: row.parent,
			cwd: "/",
			modelRegistry: {
				getAll: () => registry,
				getApiKeyForProvider: (provider: string) => Promise.resolve(provider),
				hasConfiguredAuth: () => true,
			},
		};

		const placed = yield* modelOf(caller, modelTable, { name: modelNameOf(row.name), role: "leaf" });

		const pi = yield* PiCli;

		const argv = yield* pi.launch({
			session: { id: "child", cwd: "/", dir: staging },
			ref: "delegate-1",
			name: "scout",
			message: "Review it.",
			model: placed,
			thinking: Option.none(),
			readOnly: false,
			brief: leafBrief,
		});

		const modelRuntime = yield* runtimeWith(row.logins);
		const { model, error } = resolveCliModel({ ...modelFlagsOf(argv), modelRuntime });

		const scope = yield* Effect.promise(() =>
			resolveModelScopeWithDiagnostics([...scopePatternsOf(argv)], modelRuntime),
		);

		return {
			provider: model?.provider,
			id: model?.id,
			error,
			scopeWarnings: Arr.map(scope.diagnostics, ({ message }) => message),
		};
	});

const rows: ReadonlyArray<Row> = [
	{
		from: "an ent parent, with openai and openai-codex logged in,",
		parent: onEnt,
		name: "architect",
		logins: ["openai", "openai-codex"],
		provider: "openai-codex",
		id: "gpt-6.3-astra",
	},
	{
		from: "an ent parent, with only openrouter logged in,",
		parent: onEnt,
		name: "openai/gpt-6.2-sol",
		logins: ["openrouter"],
		provider: "openai",
		id: "gpt-6.2-sol",
	},
	{
		from: "an ultra-a parent, with proxy/openai and openrouter logged in,",
		parent: onUltra,
		name: "proxy/openai/gpt-6.2-sol",
		logins: ["proxy/openai", "openrouter"],
		provider: "proxy/openai",
		id: "gpt-6.2-sol",
	},
	{
		from: "an ultra-a parent, with openrouter logged in,",
		parent: onUltra,
		name: "openrouter/openai/gpt-6.2-sol",
		logins: ["openrouter"],
		provider: "openrouter",
		id: "openai/gpt-6.2-sol",
	},
	{
		from: "an ultra-a parent, with openrouter logged in,",
		parent: onUltra,
		name: "openrouter/openrouter/auto",
		logins: ["openrouter"],
		provider: "openrouter",
		id: "openrouter/auto",
	},
];

const resolvesAsPlaced = (row: Row) =>
	Effect.map(childResolves(row), (resolved) => {
		expect(resolved).toEqual({ provider: row.provider, id: row.id, error: undefined, scopeWarnings: [] });
	});

test.each(rows)(
	"the child pi of a delegate of $from that names $name resolves to provider $provider, id $id, and scopes its models without a warning",
	(row) => runtime.runPromise(resolvesAsPlaced(row)),
);

afterAll(() => runtime.dispose());
