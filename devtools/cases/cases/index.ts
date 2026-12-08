import type { PromptCase } from "#devtools/cases/run.ts";
import { agy } from "./agy.ts";
import { cadence } from "./cadence.ts";
import { checks } from "./checks.ts";
import { dispute } from "./dispute.ts";
import { feature } from "./feature.ts";
import { findings } from "./findings.ts";
import { models } from "./models.ts";
import { roles } from "./roles.ts";

export const cases: ReadonlyArray<PromptCase> = [
	...checks,
	...findings,
	...cadence,
	...dispute,
	...feature,
	...models,
	...roles,
	...agy,
];
