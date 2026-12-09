import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import type { Run } from "#devtools/driver/index.ts";
import { terminalNameOf } from "#src/client/terminals/index.ts";
import { readLines } from "./agy.fixture.ts";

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

export const contextLabels = Effect.fn("contextLabels")(function* (run: Run) {
	const lines = yield* readLines(eventsFileOf(run));
	const events = Arr.getSomes(Arr.map(lines, (line) => decodeEvent(line)));

	const names = new Map(
		Arr.flatMap(events, ({ params }): Array<[string, string]> =>
			params.type === "created" && Predicate.isString(params.data.name) ? [[params.terminal, params.data.name]] : [],
		),
	);

	return (name: string) =>
		Arr.flatMap(events, ({ params }) => {
			const value = params.data.labels?.["pi.context"];

			return params.type === "labels" &&
				names.get(params.terminal) === terminalNameOf(name) &&
				Predicate.isString(value)
				? [{ terminal: params.terminal, value }]
				: [];
		});
});
