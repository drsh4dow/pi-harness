import type { Api, Model } from "@earendil-works/pi-ai";
import type { ExtensionContext, ModelRegistry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agyBaseModel, agyProvider } from "#src/client/agy/index.ts";
import { antigravityUsage } from "#src/client/providers/index.ts";
import { type PlanReader, accountOf, roomiestAccount } from "#src/features/claude-accounts/index.ts";
import { BadDelegate } from "./work.ts";

type ModelKey = `${string}/${string}`;

type RegistryEntry = Pick<Model<Api>, "provider" | "id">;

export const modelKeyOf = ({ provider, id }: RegistryEntry) => `${provider}/${id}`;

const sameEntry = (entry: RegistryEntry) => (other: RegistryEntry) =>
	other.provider === entry.provider && other.id === entry.id;

const splitAtFirstSlash = (key: ModelKey): RegistryEntry => {
	const [provider, ...id] = Str.split(key, "/");

	return { provider, id: Arr.join(id, "/") };
};

export const runsOnAgy = ({ provider }: Pick<RegistryEntry, "provider">): boolean => provider === agyProvider;

export const aliases = {
	astra: { provider: "openai-codex", id: "gpt-6.3-astra" },
	neon: { provider: agyProvider, id: agyBaseModel },
	opus: { provider: "ultra-a", id: "claude-opus-5-5" },
	fable: { provider: "ultra-a", id: "claude-fable-5-2" },
} as const satisfies Record<string, RegistryEntry>;

export const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export const DelegateThinking = Schema.Literals(thinkingLevels);

export type DelegateThinking = typeof DelegateThinking.Type;

export type ModelCaller = Pick<ExtensionContext, "model" | "cwd"> & {
	readonly modelRegistry: PlanReader & Pick<ModelRegistry, "hasConfiguredAuth">;
};

const choices = Arr.map(Rec.toEntries(aliases), ([alias, model]) => `\`${alias}\` (${modelKeyOf(model)})`);

export const modelChoices = `a \`provider/id\` or an alias: ${Arr.join(choices, ", ")}`;

const isModelKey = (name: string): name is ModelKey => Str.includes("/")(name);

export const namedModel = (name: string): Effect.Effect<RegistryEntry, BadDelegate> =>
	isModelKey(name)
		? Effect.succeed(splitAtFirstSlash(name))
		: Effect.fromOption(Rec.get<string, RegistryEntry>(aliases, name), () =>
				BadDelegate.make({ why: `${name} is not an alias: name ${modelChoices}` }),
			);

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

	return Arr.head(matches).pipe(
		Option.match({
			onNone: () => splitAtFirstSlash(key),
			onSome: ({ provider, id }): RegistryEntry => ({ provider, id }),
		}),
		Effect.succeed,
	);
};

const placedAlias = Effect.fn("placedAlias")(function* (ctx: ModelCaller, model: RegistryEntry) {
	const parent = ctx.model;

	const sharesModel =
		parent !== undefined &&
		!runsOnAgy(parent) &&
		Arr.some(ctx.modelRegistry.getAll(), (other) => other.provider === parent.provider && other.id === model.id);

	const provider = sharesModel ? parent.provider : model.provider;
	const account = accountOf(provider);

	if (Option.isNone(account)) {
		return { provider, id: model.id };
	}

	const roomiest = yield* roomiestAccount({ registry: ctx.modelRegistry, from: account.value, id: model.id });

	return { provider: roomiest.id, id: model.id };
});

export const modelOf = Effect.fn("modelOf")(function* (ctx: ModelCaller, name: string) {
	const spelled = isModelKey(name);
	const named = yield* spelled ? registeredAs(ctx, name) : namedModel(name);
	const whyClause = spelled ? "" : `, which the alias ${name} names,`;

	if (runsOnAgy(named)) {
		if (named.id !== agyBaseModel) {
			return yield* BadDelegate.make({
				why: `model ${modelKeyOf(named)} runs on agy, which runs only ${modelKeyOf(aliases.neon)}: name it, \`neon\` or another model`,
			});
		}

		yield* Effect.mapError(antigravityUsage, ({ message }) =>
			BadDelegate.make({
				why: `a delegate on model ${modelKeyOf(named)}${whyClause} runs on agy, which could not start: ${message}: install agy and log in, or name another model`,
			}),
		);

		return named;
	}

	const model = spelled ? named : yield* placedAlias(ctx, named);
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
