import type { Api, Model } from "@earendil-works/pi-ai";
import type { ExtensionContext, ModelRegistry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agyBaseModel, agyProvider } from "#src/client/agy/index.ts";
import { antigravityUsage } from "#src/client/providers/index.ts";
import { type PlanReader, accountOf, roomiestAccount } from "#src/features/claude-accounts/index.ts";
import { BadDelegate, type Brief } from "./work.ts";

export type ModelKey = `${string}/${string}`;

type RegistryEntry = Pick<Model<Api>, "provider" | "id">;

export const modelKeyOf = ({ provider, id }: RegistryEntry) => `${provider}/${id}`;

const sameEntry = (entry: RegistryEntry) => (other: RegistryEntry) =>
	other.provider === entry.provider && other.id === entry.id;

export const splitAtFirstSlash = (key: ModelKey): RegistryEntry => {
	const [provider, ...id] = Str.split(key, "/");

	return { provider, id: Arr.join(id, "/") };
};

export const runsOnAgy = ({ provider }: Pick<RegistryEntry, "provider">): boolean => provider === agyProvider;

const acpModel: RegistryEntry = { provider: agyProvider, id: agyBaseModel };

const directNeon: RegistryEntry = { provider: "google-ai-ultra", id: agyBaseModel };

type Route = "direct" | "acp";

interface Routed {
	readonly role: Brief["role"];
	readonly model: RegistryEntry;
}

const routeOf = ({ role, model }: Routed): Result.Result<Route, BadDelegate> => {
	if (runsOnAgy(model) && model.id !== agyBaseModel) {
		return Result.fail(
			BadDelegate.make({
				why: `model ${modelKeyOf(model)} runs on agy, which runs only ${modelKeyOf(acpModel)}: name it, \`lead\` or another model`,
			}),
		);
	}

	if (runsOnAgy(model) || (role === "leaf" && sameEntry(directNeon)(model))) {
		return Result.succeed("acp");
	}

	return Result.succeed("direct");
};

export const routesOverAcp = (routed: Routed): boolean => Result.getOrElse(routeOf(routed), () => "direct") === "acp";

const isModelKey = (name: string): name is ModelKey => Str.includes("/")(name);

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
	lead: {
		provider: "antigravity",
		id: "gemini-4-neon",
		thinking: "xhigh",
		use: "owning every slice and cut pass by default. As a leaf, dispute simplicity before code, cut, delete, simplify, optimize with a profile and benchmark, or write copy and docs from checked facts. Review `code`, `mechanical` or `architect` edits",
	},
	architect: {
		provider: "openai-codex",
		id: "gpt-6.3-astra",
		thinking: "high",
		use: "architecture, one-way-door shapes, system specs, arena design runners, one-shot proof by run in interrogate, and explicit UI/UX work only. Never review, judge an arena, run babysit or swarm review lanes, or lead cuts or simplification",
	},
	code: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		thinking: "high",
		use: "implementing, debugging, research and verification. Review `lead`, `architect` or human edits",
	},
	mechanical: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		thinking: "medium",
		use: "an exact transformation with a named check, such as a scoped local rename, a fixed substitution or a checked codemod. Check every match and exception. Return ambiguous matches unedited",
	},
} as const satisfies Aliases;

const panel = ["lead", "architect", "code"] as const satisfies ReadonlyArray<keyof typeof aliases>;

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
		"Honor a human's model override only when `STATE.md` quotes it verbatim with its date and exact scope, and only within that scope. Handoff notes, `facts.md` and casual parent phrasing never override this table. Never downgrade silently.",
		"Review fresh, outside every family that edited the phase, the owner included if it edited. Read the editors from this task's record or owner report, not from the git author or the account. `code` and `mechanical` share a family.",
		"Phase-gate mixed `code` and `lead` work on one PR: `lead` reviews `code`'s diff, then `lead` simplifies or edits copy, then `code` verifies `lead`'s diff with `reviews`. Wave cut PRs stay `lead`-only with a `code` review. Split a mixed PR that was not sequenced.",
		"Stop and report blocked when required independence or capability is unavailable, even when the user named the model. When the editors are unknown and independence is optional, use `code` and disclose the overlap risk.",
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
	const registry = ctx.modelRegistry.getAll();

	const own = Option.filter(
		Option.fromUndefinedOr(ctx.model),
		(caller) =>
			!runsOnAgy(caller) && Arr.some(registry, (model) => model.provider === caller.provider && model.id === id),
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

	return Arr.head(matches).pipe(
		Option.match({
			onNone: () => splitAtFirstSlash(key),
			onSome: ({ provider, id }): RegistryEntry => ({ provider, id }),
		}),
		Effect.succeed,
	);
};

const resolvedOf = (ctx: ModelCaller, table: ModelTable, name: ModelName) =>
	ModelName.$match(name, {
		Spelled: ({ key }) =>
			Effect.map(registeredAs(ctx, key), (model) => ({
				spelled: Option.some(model.provider),
				named: model,
				model,
				whyClause: "",
			})),
		Alias: ({ alias }) =>
			Effect.fromOption(Rec.get(table.aliases, alias), () =>
				BadDelegate.make({ why: `${alias} is not an alias: name ${modelChoices(table)}` }),
			).pipe(
				Effect.map((entry) => ({
					spelled: Option.none<string>(),
					named: { provider: entry.provider, id: entry.id },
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

const directModelOf = Effect.fn("directModelOf")(function* (ctx: ModelCaller, resolved: Resolved) {
	const { whyClause } = resolved;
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

const agyPreflight = ({ named, whyClause }: Resolved) =>
	Effect.mapError(antigravityUsage, ({ message }) =>
		BadDelegate.make({
			why: `a delegate on model ${modelKeyOf(named)}${whyClause} runs on agy, which could not start: ${message}: install agy and log in, or name another model`,
		}),
	);

export const modelOf = Effect.fn("modelOf")(function* (
	ctx: ModelCaller,
	table: ModelTable,
	{ name, role }: { readonly name: ModelName; readonly role: Brief["role"] },
) {
	const resolved = yield* resolvedOf(ctx, table, name);
	const route = yield* Effect.fromResult(routeOf({ role, model: resolved.named }));

	if (route === "direct") {
		return yield* directModelOf(ctx, resolved);
	}

	yield* agyPreflight(resolved);

	return acpModel;
});
