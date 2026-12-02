import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import { accountOf, type PlanReader, roomiestAccount } from "#src/features/claude-accounts/index.ts";
import {
	baaProviders,
	isBaa,
	LineageStanding,
	phiProvider,
	sealedId,
	sessionStanding,
	type Standing,
} from "#src/features/phi/index.ts";
import { BadDelegate } from "./work.ts";

export type ModelKey = `${string}/${string}`;

const isModelKey = (name: string): name is ModelKey => Str.includes("/")(name);

export type ModelName = Data.TaggedEnum<{
	Alias: { readonly alias: string };
	Spelled: { readonly key: ModelKey };
}>;

export const ModelName = Data.taggedEnum<ModelName>();

export const modelNameOf = (name: string): ModelName =>
	isModelKey(name) ? ModelName.Spelled({ key: name }) : ModelName.Alias({ alias: name });

export interface Alias {
	readonly provider: string;
	readonly id: string;
	readonly use: string;
}

export interface ModelTable {
	readonly aliases: Readonly<Record<string, Alias>>;
	readonly panel: ReadonlyArray<string>;
}

type Aliases = Readonly<Record<string, Alias> & Record<ModelKey, never>>;

export const aliases = {
	judgment: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		use: "implementation, design, synthesis, prose, and anything that needs taste",
	},
	worker: {
		provider: "ultra-a",
		id: "claude-opus-5-5",
		use: "swarm workers, verification lanes, mechanical edits, research, web search, investigation, scouting, and fan-out aggregation",
	},
	investigator: {
		provider: "openai",
		id: "gpt-6.1-sol",
		use: "a second opinion from another vendor: code review, audits, and the arena judge for a Claude parent",
	},
	fable: {
		provider: "ultra-a",
		id: "claude-fable-5-2",
		use: "a panel seat. Outside a panel only when the user names it for the task or two `judgment` runs of the same brief failed their check, and say which. Difficulty alone never qualifies",
	},
	divergent: {
		provider: "opencode-go",
		id: "glm-5.3-flash",
		use: "the arena skill's extra runner, and nothing else",
	},
} as const satisfies Aliases;

const panel: ReadonlyArray<keyof typeof aliases> = ["fable", "worker", "investigator"];

export const modelTable: ModelTable = { aliases, panel };

export type ModelCaller = Pick<ExtensionContext, "model" | "cwd"> & {
	readonly modelRegistry: PlanReader;
	readonly sessionManager: Pick<ExtensionContext["sessionManager"], "getEntries">;
};

export const modelDescription = (table: ModelTable) => {
	const entries = Rec.toEntries(table.aliases);
	const named = Arr.map(entries, ([alias, { provider, id, use }]) => `\`${alias}\` (${provider}/${id}) for ${use}`);

	const sentences = [
		`\`provider/id\`, or an alias: ${Arr.join(named, "; ")}.`,
		"It overrides the model an instructions file names, and is required when the file names none.",
		`The panel, for work a skill runs once on each: ${Arr.join(table.panel, ", ")}.`,
	];

	return Arr.join(sentences, " ");
};

const aliasedModel = (ctx: ModelCaller, { provider: home, id }: Alias) => {
	const registry = ctx.modelRegistry.getAll();

	const own = Option.filter(Option.fromUndefinedOr(ctx.model), ({ provider }) =>
		Arr.some(registry, (model) => model.provider === provider && model.id === id),
	);

	const provider = Option.match(own, { onNone: () => home, onSome: (model) => model.provider });

	return `${provider}/${id}`;
};

export const modelChoices = (table: ModelTable) => {
	const named = Arr.map(Rec.keys(table.aliases), (alias) => `\`${alias}\``);

	return `an alias (${Arr.join(named, ", ")}) or a \`provider/id\`, your own included`;
};

const resolvedOf = (ctx: ModelCaller, table: ModelTable, name: ModelName) =>
	ModelName.$match(name, {
		Spelled: ({ key }) => {
			const [provider, ...id] = Str.split(key, "/");

			return Effect.succeed({
				id: Arr.join(id, "/"),
				spelled: Option.some(provider),
				model: key,
				naming: `The model \`${key}\``,
				whyClause: "",
			});
		},
		Alias: ({ alias }) =>
			Effect.fromOption(Rec.get(table.aliases, alias), () =>
				BadDelegate.make({ why: `${alias} is not an alias: name ${modelChoices(table)}` }),
			).pipe(
				Effect.map((entry) => ({
					id: entry.id,
					spelled: Option.none<string>(),
					model: aliasedModel(ctx, entry),
					naming: `The alias \`${alias}\` names ${entry.provider}/${entry.id}`,
					whyClause: `, which the alias ${alias} names,`,
				})),
			),
	});

type Resolved = Effect.Success<ReturnType<typeof resolvedOf>>;

const isRegistered = (ctx: ModelCaller) => (key: string) =>
	Arr.some(ctx.modelRegistry.getAll(), ({ provider, id }) => `${provider}/${id}` === key);

interface Placement {
	readonly model: string;
	readonly whyClause: string;
	readonly substitution: Option.Option<string>;
}

type Protected = Exclude<Standing, "open">;

const sealedModel = `${phiProvider}/${sealedId}`;

const runs = (model: string, whyClause: string): Placement => ({
	model,
	whyClause,
	substitution: Option.none(),
});

const openPlacement = Effect.fn("openPlacement")(function* (
	ctx: ModelCaller,
	{ spelled, model, id, whyClause }: Resolved,
) {
	const account = accountOf(Arr.headNonEmpty(Str.split(model, "/")));

	if (Option.isSome(spelled) || Option.isNone(account)) {
		return runs(model, whyClause);
	}

	const roomiest = yield* roomiestAccount({ registry: ctx.modelRegistry, from: account.value, id });

	return runs(`${roomiest.id}/${id}`, whyClause);
});

const substituted = (ctx: ModelCaller, standing: Protected, { naming, model }: Resolved) => {
	const carriers = standing === "held" ? "no BAA provider" : "neither phi-router nor a BAA provider";

	if (!isRegistered(ctx)(sealedModel)) {
		const uncovered = Arr.headNonEmpty(Str.split(model, "/"));

		return Effect.fail(
			BadDelegate.make({
				why: `${naming}, which ${carriers} carries. Your lineage is protected (${standing}), so this delegate may not run on ${uncovered}, and ${sealedModel} is not in the model registry to take its place`,
			}),
		);
	}

	const sentence = `${naming}, which ${carriers} carries, so this delegate runs on ${sealedModel}.`;

	return Effect.succeed<Placement>({ model: sealedModel, whyClause: "", substitution: Option.some(sentence) });
};

const protectedPlacement = (ctx: ModelCaller, standing: Protected, resolved: Resolved) => {
	const carries = (provider: string) => isRegistered(ctx)(`${provider}/${resolved.id}`);

	if (Option.exists(resolved.spelled, isBaa) || resolved.model === sealedModel) {
		return Effect.succeed(runs(resolved.model, ""));
	}

	if (standing === "routing" && carries(phiProvider)) {
		return Effect.succeed(runs(`${phiProvider}/${resolved.id}`, ""));
	}

	return Option.match(Arr.findFirst(baaProviders, carries), {
		onSome: (provider) => Effect.succeed(runs(`${provider}/${resolved.id}`, "")),
		onNone: () => substituted(ctx, standing, resolved),
	});
};

const modelsRunOn = (ctx: ModelCaller) => [
	...Arr.flatMap(ctx.sessionManager.getEntries(), (entry) =>
		entry.type === "model_change" ? [{ provider: entry.provider, id: entry.modelId }] : [],
	),
	...Option.toArray(Option.fromUndefinedOr(ctx.model)),
];

export const modelOf = Effect.fn("modelOf")(function* (ctx: ModelCaller, table: ModelTable, name: ModelName) {
	const resolved = yield* resolvedOf(ctx, table, name);
	const standing = sessionStanding({ lineage: yield* LineageStanding, models: modelsRunOn(ctx) });

	const placement =
		standing === "open" ? yield* openPlacement(ctx, resolved) : yield* protectedPlacement(ctx, standing, resolved);

	if (!isRegistered(ctx)(placement.model)) {
		return yield* BadDelegate.make({
			why: `model ${placement.model}${placement.whyClause} is not in the model registry`,
		});
	}

	return { ...placement, standing };
});
