import { calculateCost } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Struct from "effect/Struct";

const googleModels = getBuiltinModels("google");

const googleModel = (id: string) => Arr.findFirst(googleModels, (model) => model.id === id);

export const googleAiUltraPricedModels = (): Array<ProviderModelConfig> =>
	Arr.map(getBuiltinModels("google-ai-ultra"), (model) => ({
		...Struct.omit(model, ["api", "baseUrl", "provider"]),
		cost: Option.match(googleModel(model.id), { onNone: () => model.cost, onSome: ({ cost }) => cost }),
	}));

interface Reply {
	readonly provider: string;
	readonly model?: string;
	readonly usage: {
		readonly input: number;
		readonly output: number;
		readonly cacheRead: number;
		readonly cacheWrite: number;
		readonly cost: { readonly total: number };
	};
}

export const replyListCost = ({ provider, model, usage }: Reply): number => {
	if (usage.cost.total > 0 || provider !== "google-ai-ultra") {
		return usage.cost.total;
	}

	return Option.fromUndefinedOr(model).pipe(
		Option.flatMap(googleModel),
		Option.match({
			onNone: () => 0,
			onSome: (google) =>
				calculateCost(google, {
					...usage,
					totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				}).total,
		}),
	);
};
