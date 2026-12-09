import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";

import { entryKind } from "#src/features/owned-work/index.ts";

const DelegateStarted = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({
		type: Schema.Literal("delegate-started"),
		handle: Schema.String,
		name: Schema.String,
		child_session_id: Schema.String,
	}),
});

const Outcome = Schema.Struct({
	status: Schema.String,
	text: Schema.optionalKey(Schema.String),
	answer: Schema.optionalKey(Schema.String),
});

const JobSettled = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	timestamp: Schema.String,
	data: Schema.Struct({
		type: Schema.Literal("job-settled"),
		handle: Schema.String,
		outcome: Outcome,
		exit_code: Schema.NullOr(Schema.Finite).pipe(Schema.optionalKey),
	}),
});

export type JobSettled = typeof JobSettled.Type;

export const TextPart = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const decodedIn = <Decoded extends Schema.ConstraintDecoder<unknown>>(schema: Decoded) => {
	const decode = Schema.decodeUnknownOption(schema);

	return (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<Decoded["Type"]> =>
		Arr.getSomes(Arr.map(entries, (entry) => decode(entry)));
};

export const delegatesStarted = decodedIn(DelegateStarted);

export const jobsSettled = decodedIn(JobSettled);

export const wakesWith = <Details extends Schema.Codec<unknown>>(details: Details) =>
	decodedIn(
		Schema.Struct({
			type: Schema.Literal("custom_message"),
			customType: Schema.Literal(entryKind),
			timestamp: Schema.String,
			details,
		}),
	);
