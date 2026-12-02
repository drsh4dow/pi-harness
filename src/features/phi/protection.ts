import type { Api, Model } from "@earendil-works/pi-ai";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Option from "effect/Option";

import { accounts } from "#src/features/claude-accounts/index.ts";

export const phiProvider = "phi";

export const sealedId = "sealed";

type Selection = Pick<Model<Api>, "provider" | "id">;

export const baaProviders: ReadonlyArray<string> = [
	...Arr.flatMap(accounts, (account) => (account.baa ? [account.id] : [])),
	"openai",
];

export const isPhi = (model: Selection | undefined) => model !== undefined && model.provider === phiProvider;

export const isBaa = (provider: string) => Arr.contains(baaProviders, provider);

const standings = ["open", "routing", "held"] as const;

export type Standing = (typeof standings)[number];

const stricter = (left: Standing, right: Standing): Standing =>
	standings.indexOf(left) >= standings.indexOf(right) ? left : right;

const modelStanding = (model: Selection): Standing => {
	if (!isPhi(model)) {
		return "open";
	}

	return model.id === sealedId ? "held" : "routing";
};

export const sessionStanding = ({
	lineage,
	models,
}: {
	readonly lineage: Standing;
	readonly models: ReadonlyArray<Selection>;
}): Standing => Arr.reduce(models, lineage, (standing, model) => stricter(standing, modelStanding(model)));

export class LineageStanding extends Context.Service<LineageStanding, Standing>()(
	"pi-harness/features/phi/protection/LineageStanding",
) {}

const standingVariable = "PHI_STANDING";

type Env = Readonly<Record<string, string | undefined>>;

export const lineageFromEnv = (env: Env): Standing => {
	const value = env[standingVariable];

	if (value === undefined) {
		return "open";
	}

	return Option.getOrElse(
		Arr.findFirst(standings, (standing) => standing === value),
		() => "held",
	);
};

export const lineageEnv = ({ inherited, lineage }: { readonly inherited: Env; readonly lineage: Standing }) => ({
	[standingVariable]: stricter(lineageFromEnv(inherited), lineage),
});
