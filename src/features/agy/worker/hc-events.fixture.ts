import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import type { Run } from "#devtools/driver/index.ts";
import { terminalNameOf } from "#src/client/terminals/index.ts";
import { readLines } from "#src/features/agy/agy.fixture.ts";

const eventsFileOf = (run: Run) => `${run.home}/hc-events.jsonl`;

export const followEvents = (run: Run) =>
	run.exec(["sh", "-c", `setsid -f hc events --json >'${eventsFileOf(run)}' 2>&1 </dev/null`]);

const EventData = Schema.Struct({
	name: Schema.NullOr(Schema.String).pipe(Schema.optionalKey),
	labels: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.optionalKey),
});

const HcEvent = Schema.Struct({
	params: Schema.Struct({ terminal: Schema.String, type: Schema.String, data: EventData }),
});

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(HcEvent));

export const hcEvents = Effect.fn("hcEvents")(function* (run: Run) {
	const lines = yield* readLines(eventsFileOf(run));
	const events = Arr.getSomes(Arr.map(lines, (line) => decodeEvent(line)));

	const terminalsOf = (name: string) =>
		Arr.flatMap(events, ({ params }) =>
			params.type === "created" && params.data.name === terminalNameOf(name) ? [params.terminal] : [],
		);

	const labelsOf = (name: string) => {
		const terminals = terminalsOf(name);

		return Arr.flatMap(events, ({ params }) => {
			const value = params.data.labels?.["pi.context"];

			return params.type === "labels" && Arr.contains(terminals, params.terminal) && Predicate.isString(value)
				? [{ terminal: params.terminal, value }]
				: [];
		});
	};

	return { terminalsOf, labelsOf };
});
