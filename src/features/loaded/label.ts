import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { labelTerminal, ownTerminal } from "#src/client/terminals/index.ts";
import { type GuideKind, type Index, Loaded } from "./context.ts";

export const labelKey = "pi.context";

const Count = Schema.Finite;

export const ContextLabel = Schema.Struct({
	loaded: Schema.Array(Loaded),
	available: Schema.Struct({ skill: Count, principle: Count, playbook: Count }),
});

export type ContextLabel = typeof ContextLabel.Type;

const encodeLabel = Schema.encodeEffect(Schema.fromJsonString(ContextLabel));

export const labelText = (label: ContextLabel) => encodeLabel(label);

const countOf = (index: Index, kind: GuideKind) => Arr.length(Arr.filter(index.guides, (guide) => guide.kind === kind));

export const contextLabelOf = ({
	index,
	loaded,
}: {
	readonly index: Index;
	readonly loaded: ReadonlyArray<Loaded>;
}): ContextLabel => ({
	loaded,
	available: {
		skill: countOf(index, "skill"),
		principle: countOf(index, "principle"),
		playbook: countOf(index, "playbook"),
	},
});

export const publishContext = Effect.fn("publishContext")(function* (label: ContextLabel) {
	const terminal = yield* ownTerminal;

	if (Option.isSome(terminal)) {
		const text = yield* labelText(label);

		yield* labelTerminal({ terminal: terminal.value, labels: { [labelKey]: text } });
	}
});
