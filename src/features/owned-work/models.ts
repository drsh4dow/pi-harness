import type { Api, Model } from "@earendil-works/pi-ai";
import type { ExtensionContext, ModelRegistry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Config from "effect/Config";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	agyModel,
	agyReady,
	agyRootProvider,
	buildHook,
	globalRuleTextMessage,
	hookFiles,
	settingsNotObjectMessage,
	syncPlugin,
} from "#src/client/agy/index.ts";
import { accountOf, type PlanReader, roomiestAccount } from "#src/features/claude-accounts/index.ts";
import { BadDelegate } from "./work.ts";

export type ModelKey = `${string}/${string}`;

type RegistryEntry = Pick<Model<Api>, "provider" | "id">;

export const modelKeyOf = ({ provider, id }: RegistryEntry) => `${provider}/${id}`;

const sameEntry = (entry: RegistryEntry) => (other: RegistryEntry) =>
	other.provider === entry.provider && other.id === entry.id;

export const splitAtFirstSlash = (key: ModelKey): RegistryEntry => {
	const [provider, ...id] = Str.split(key, "/");

	return { provider, id: Arr.join(id, "/") };
};

const isModelKey = (name: string): name is ModelKey => Str.includes("/")(name);

export const runsOnAgy = ({ provider }: Pick<RegistryEntry, "provider">): boolean => provider === "agy";

export type ModelName = Data.TaggedEnum<{
	Alias: { readonly alias: string };
	Spelled: { readonly key: ModelKey };
}>;

export const ModelName = Data.taggedEnum<ModelName>();

export const modelNameOf = (name: string): ModelName =>
	isModelKey(name) ? ModelName.Spelled({ key: name }) : ModelName.Alias({ alias: name });

export const DelegateThinking = Schema.Literals(["high", "medium"]);

export type DelegateThinking = typeof DelegateThinking.Type;

type AliasThinking = DelegateThinking | "xhigh";

export interface Alias {
	readonly provider: string;
	readonly id: string;
	readonly thinking: AliasThinking;
	readonly use: string;
}

export interface ModelTable {
	readonly aliases: Readonly<Record<string, Alias>>;
	readonly panel: ReadonlyArray<string>;
}

type Aliases = Readonly<Record<string, Alias> & Record<ModelKey, never>>;

export const aliases = {
	code: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		thinking: "high",
		use: "implementation, design, synthesis, prose, research, verification, dispute, cut-pass, and anything that needs taste or judgment",
	},
	mechanical: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		thinking: "medium",
		use: "low-effort mechanical work only: mechanical edits, file and chat sweeps such as recall, scouting, and classifiers",
	},
	review: {
		provider: "agy",
		id: agyModel,
		thinking: "xhigh",
		use: "a panel seat, and independent code review, security audit, or second opinion on Anthropic-authored work",
	},
	escalate: {
		provider: "ultra-a",
		id: "claude-fable-5-2",
		thinking: "high",
		use: "a panel seat. Outside a panel only when the user names it for the task or two `code` runs of the same brief failed their check, and say which. Difficulty alone never qualifies",
	},
	advisory: {
		provider: "openai",
		id: "gpt-6.2-sol",
		thinking: "high",
		use: "a lower-weight third-vendor opinion: excluded from default 3-seat panels, used for tie-breaks or when asked for a 4-seat review, or as a fallback cross-judge",
	},
} as const satisfies Aliases;

const panel: ReadonlyArray<keyof typeof aliases> = ["escalate", "code", "review"];

export const modelTable: ModelTable = { aliases, panel };

export type ModelCaller = Pick<ExtensionContext, "model" | "cwd"> & {
	readonly modelRegistry: PlanReader & Pick<ModelRegistry, "hasConfiguredAuth">;
};

export const modelDescription = (table: ModelTable) => {
	const entries = Rec.toEntries(table.aliases);

	const named = Arr.map(
		entries,
		([alias, { provider, id, thinking, use }]) => `\`${alias}\` (${provider}/${id}, ${thinking}) for ${use}`,
	);

	const sentences = [
		`\`provider/id\`, or an alias: ${Arr.join(named, "; ")}.`,
		"It overrides the model an instructions file names, and is required when the file names none.",
		`The panel, for work a skill runs once on each: ${Arr.join(table.panel, ", ")}.`,
	];

	return Arr.join(sentences, " ");
};

export const aliasThinking: {
	(name: ModelName): (table: ModelTable) => Option.Option<AliasThinking>;
	(table: ModelTable, name: ModelName): Option.Option<AliasThinking>;
} = Function.dual(2, (table: ModelTable, name: ModelName): Option.Option<AliasThinking> =>
	ModelName.$match(name, {
		Spelled: () => Option.none(),
		Alias: ({ alias }) => Option.map(Rec.get(table.aliases, alias), (entry) => entry.thinking),
	}),
);

const aliasedModel = (ctx: ModelCaller, { provider: home, id }: Alias) => {
	if (runsOnAgy({ provider: home })) {
		return { provider: home, id };
	}

	const registry = ctx.modelRegistry.getAll();

	const own = Option.filter(Option.fromUndefinedOr(ctx.model), ({ provider }) =>
		Arr.some(registry, (model) => model.provider === provider && model.id === id),
	);

	const provider = Option.match(own, { onNone: () => home, onSome: (model) => model.provider });

	return { provider, id };
};

export const modelChoices = (table: ModelTable) => {
	const named = Arr.map(Rec.keys(table.aliases), (alias) => `\`${alias}\``);

	return `an alias (${Arr.join(named, ", ")}) or a \`provider/id\`, your own included`;
};

const registeredAs = (ctx: ModelCaller, key: ModelKey) => {
	const matches = Arr.filter(ctx.modelRegistry.getAll(), (model) => modelKeyOf(model) === key);

	if (matches.length > 1) {
		const candidates = Arr.map(matches, ({ provider, id }) => `provider \`${provider}\` id \`${id}\``);

		return Effect.fail(
			BadDelegate.make({
				why: `The model \`${key}\` matches more than one model in the registry, so it names no one provider: ${Arr.join(candidates, ", ")}`,
			}),
		);
	}

	return Effect.succeed(
		Option.match(Arr.head(matches), {
			onNone: () => splitAtFirstSlash(key),
			onSome: ({ provider, id }): RegistryEntry => ({ provider, id }),
		}),
	);
};

const resolvedOf = (ctx: ModelCaller, table: ModelTable, name: ModelName) =>
	ModelName.$match(name, {
		Spelled: ({ key }) =>
			Effect.map(registeredAs(ctx, key), (model) => ({
				spelled: Option.some(model.provider),
				model,
				whyClause: "",
			})),
		Alias: ({ alias }) =>
			Effect.fromOption(Rec.get(table.aliases, alias), () =>
				BadDelegate.make({ why: `${alias} is not an alias: name ${modelChoices(table)}` }),
			).pipe(
				Effect.map((entry) => ({
					spelled: Option.none<string>(),
					model: aliasedModel(ctx, entry),
					whyClause: `, which the alias ${alias} names,`,
				})),
			),
	});

type Resolved = Effect.Success<ReturnType<typeof resolvedOf>>;

const placementOf = Effect.fn("placementOf")(function* (ctx: ModelCaller, { spelled, model }: Resolved) {
	const account = accountOf(model.provider);

	if (Option.isSome(spelled) || Option.isNone(account)) {
		return model;
	}

	const roomiest = yield* roomiestAccount({ registry: ctx.modelRegistry, from: account.value, id: model.id });

	return { provider: roomiest.id, id: model.id };
});

const agentDir = `${import.meta.dirname}/../../../agent`;

const agentBin = `${agentDir}/bin`;

const unready = "install agy and log in, or name another model";

const agyPreflight = Effect.gen(function* () {
	const home = yield* Effect.orElseSucceed(Config.String("HOME"), () => "~");

	yield* agyReady;
	yield* buildHook(hookFiles(agentDir));
	yield* syncPlugin({ binDir: agentBin, home });
}).pipe(
	Effect.catchTags({
		AgyError: ({ args, why }) => Effect.fail(`${Arr.join(args, " ")} failed: ${why}: ${unready}`),
		GlobalRuleText: (error) => Effect.fail(`${globalRuleTextMessage(error)}, or name another model`),
		SettingsNotObject: (error) => Effect.fail(`${settingsNotObjectMessage(error)}, or name another model`),
		HookBundleError: ({ bundle, why }) => Effect.fail(`building ${bundle} failed: ${why}, or name another model`),
		PlatformError: ({ message }) => Effect.fail(`${message}: ${unready}`),
	}),
);

export const modelOf = Effect.fn("modelOf")(function* (ctx: ModelCaller, table: ModelTable, name: ModelName) {
	const resolved = yield* resolvedOf(ctx, table, name);
	const { whyClause } = resolved;

	if (resolved.model.provider === agyRootProvider) {
		return yield* BadDelegate.make({
			why: `model ${modelKeyOf(resolved.model)}${whyClause} runs on provider ${agyRootProvider}, which only the agy root loads, so its delegate could not start: name the alias review for a Gemini delegate, or name another model`,
		});
	}

	if (runsOnAgy(resolved.model)) {
		yield* Effect.mapError(agyPreflight, (why) =>
			BadDelegate.make({
				why: `model ${modelKeyOf(resolved.model)}${whyClause} runs on agy, which could not start its delegate: ${why}`,
			}),
		);

		return resolved.model;
	}

	const model = yield* placementOf(ctx, resolved);
	const key = modelKeyOf(model);
	const registry = ctx.modelRegistry.getAll();
	const { provider } = model;

	const registered = yield* Effect.fromOption(Arr.findFirst(registry, sameEntry(model)), () =>
		BadDelegate.make({ why: `model ${key}${whyClause} is not in the model registry` }),
	);

	const twins = Arr.dedupe(
		Arr.filterMap(registry, (other) =>
			other.provider !== provider && Str.toLowerCase(other.provider) === Str.toLowerCase(provider)
				? Result.succeed(other.provider)
				: Result.failVoid,
		),
	);

	if (Arr.isReadonlyArrayNonEmpty(twins)) {
		return yield* BadDelegate.make({
			why: `model ${key}${whyClause} runs on provider ${provider}, but the model registry also holds provider ${Arr.join(twins, ", ")}, and pi's --provider cannot tell provider ids apart that differ only in case: rename one in models.json or name another model`,
		});
	}

	if (!ctx.modelRegistry.hasConfiguredAuth(registered)) {
		return yield* BadDelegate.make({
			why: `model ${key}${whyClause} has no login on this machine, so its delegate could not start: log in to ${provider} or name another model`,
		});
	}

	return model;
});
