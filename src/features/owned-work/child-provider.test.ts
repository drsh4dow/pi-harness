import { afterAll, expect, test } from "bun:test";

import type { Api, Model } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import { ModelRuntime, resolveCliModel, SessionManager } from "@earendil-works/pi-coding-agent";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Option from "effect/Option";

import { PiCli, piCliLayer, type StagedBrief } from "#src/client/pi/index.ts";
import { ClaudeUsage } from "#src/client/providers/index.ts";
import { LineageStanding, type Standing } from "#src/features/phi/index.ts";
import { modelNameOf, modelOf, modelTable } from "./models.ts";

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const on = (provider: string, id: string): Model<Api> => ({ ...opus, provider, id });

const onEnt = on("ent", opus.id);

const onUltra = on("ultra-a", opus.id);

const registry = [
	onEnt,
	onUltra,
	on("phi", "sealed"),
	on("openai", "gpt-6.1-sol"),
	on("openrouter", "openai/gpt-6.1-sol"),
	on("proxy/openai", "gpt-6.1-sol"),
	on("openrouter", "auto"),
	on("openrouter", "openrouter/auto"),
];

const staging = `${Bun.env["TMPDIR"] ?? "/tmp"}/child-provider-test-${String(process.pid)}`;

const cli = Layer.provideMerge(piCliLayer(["/entrypoint.ts"]), NodeServices.layer);

const runtime = ManagedRuntime.make(Layer.merge(cli, Layer.mock(ClaudeUsage)({})));

const leafBrief: StagedBrief = {
	role: "leaf",
	goal: "Review the retries.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.none(),
	sharedDocuments: [],
	instructions: Option.none(),
};

const valueAfter = (argv: ReadonlyArray<string>, flag: string) =>
	Option.flatMap(
		Arr.findFirstIndex(argv, (arg) => arg === flag),
		(at) => Arr.get(argv, at + 1),
	);

const modelFlagsOf = (argv: ReadonlyArray<string>) => ({
	...Option.match(valueAfter(argv, "--provider"), { onNone: () => ({}), onSome: (cliProvider) => ({ cliProvider }) }),
	...Option.match(valueAfter(argv, "--model"), { onNone: () => ({}), onSome: (cliModel) => ({ cliModel }) }),
});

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
			}),
	);

interface Row {
	readonly from: string;
	readonly parent: Model<Api>;
	readonly lineage: Standing;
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
			sessionManager: SessionManager.inMemory("/"),
		};

		const placement = yield* Effect.provideService(
			modelOf(caller, modelTable, modelNameOf(row.name)),
			LineageStanding,
			row.lineage,
		);

		const pi = yield* PiCli;

		const argv = yield* pi.launch({
			session: { id: "child", cwd: "/", dir: staging },
			name: "scout",
			message: "Review it.",
			model: placement.model,
			thinking: Option.none(),
			readOnly: false,
			brief: leafBrief,
		});

		const modelRuntime = yield* runtimeWith(row.logins);
		const { model, error } = resolveCliModel({ ...modelFlagsOf(argv), modelRuntime });

		return { provider: model?.provider, id: model?.id, error };
	});

const rows: ReadonlyArray<Row> = [
	{
		from: "a held parent, with only openrouter logged in,",
		parent: onEnt,
		lineage: "held",
		name: "investigator",
		logins: ["openrouter"],
		provider: "openai",
		id: "gpt-6.1-sol",
	},
	{
		from: "a held parent, with only openrouter logged in,",
		parent: onEnt,
		lineage: "held",
		name: "openai/gpt-6.1-sol",
		logins: ["openrouter"],
		provider: "openai",
		id: "gpt-6.1-sol",
	},
	{
		from: "an open parent, with proxy/openai and openrouter logged in,",
		parent: onUltra,
		lineage: "open",
		name: "proxy/openai/gpt-6.1-sol",
		logins: ["proxy/openai", "openrouter"],
		provider: "proxy/openai",
		id: "gpt-6.1-sol",
	},
	{
		from: "an open parent, with openrouter logged in,",
		parent: onUltra,
		lineage: "open",
		name: "openrouter/openai/gpt-6.1-sol",
		logins: ["openrouter"],
		provider: "openrouter",
		id: "openai/gpt-6.1-sol",
	},
	{
		from: "an open parent, with openrouter logged in,",
		parent: onUltra,
		lineage: "open",
		name: "openrouter/openrouter/auto",
		logins: ["openrouter"],
		provider: "openrouter",
		id: "openrouter/auto",
	},
];

const resolvesAsPlaced = (row: Row) =>
	Effect.map(childResolves(row), (resolved) => {
		expect(resolved).toEqual({ provider: row.provider, id: row.id, error: undefined });
	});

test.each(rows)("the child pi of a delegate of $from that names $name resolves to provider $provider, id $id", (row) =>
	runtime.runPromise(resolvesAsPlaced(row)),
);

const cleanUp = Effect.andThen(
	runtime.disposeEffect,
	Effect.promise(() => Bun.$`rm -rf ${staging}`.quiet()),
);

afterAll(() => Effect.runPromise(cleanUp));
