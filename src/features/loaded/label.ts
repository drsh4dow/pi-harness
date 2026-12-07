import * as Schema from "effect/Schema";

import { Loaded } from "./context.ts";

export const labelKey = "pi.context";

const Count = Schema.Finite;

export const ContextLabel = Schema.Struct({
	loaded: Schema.Array(Loaded),
	available: Schema.Struct({ skill: Count, principle: Count, playbook: Count }),
});

export type ContextLabel = typeof ContextLabel.Type;
