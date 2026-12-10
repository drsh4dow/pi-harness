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
