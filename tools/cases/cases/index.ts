import type { PromptCase } from "#tools/cases/run.ts";
import { authoring } from "./authoring.ts";
import { cadence } from "./cadence.ts";
import { checks } from "./checks.ts";
import { dispute } from "./dispute.ts";
import { docs } from "./docs.ts";
import { findings } from "./findings.ts";
import { freshDelegates } from "./fresh-delegates.ts";
import { guides } from "./guides.ts";
import { memory } from "./memory.ts";
import { messages } from "./messages.ts";
import { receipts } from "./receipts.ts";
import { roles } from "./roles.ts";
import { statechart } from "./statechart.ts";

export const cases: ReadonlyArray<PromptCase> = [
	...authoring,
	...checks,
	...findings,
	...freshDelegates,
	...guides,
	...cadence,
	...dispute,
	...docs,
	...memory,
	...messages,
	...receipts,
	...roles,
	...statechart,
];
