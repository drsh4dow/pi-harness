import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { stdoutOf } from "#src/client/child-process/index.ts";
import type { Window } from "#src/client/providers/claude-usage/index.ts";

export class AntigravityError extends Schema.TaggedError<AntigravityError, { readonly brand: unique symbol }>()(
	"AntigravityError",
	{
		message: Schema.String,
	},
) {}

const BucketWire = Schema.Struct({
	window: Schema.String,
	remaining_fraction: Schema.Finite,
	reset_time: Schema.String.pipe(Schema.NullOr, Schema.optionalKey),
});

const GroupWire = Schema.Struct({ name: Schema.String, buckets: Schema.Array(BucketWire) });

const DataWire = Schema.Struct({ groups: Schema.Array(GroupWire) });

const UsageWire = Schema.Struct({
	status: Schema.Literal("SUCCESS"),
	command: Schema.Struct({ data: DataWire }),
});

type BucketWire = typeof BucketWire.Type;

type GroupWire = typeof GroupWire.Type;

type UsageWire = typeof UsageWire.Type;

const decodeUsage = Schema.decodeEffect(Schema.fromJsonString(UsageWire));

const RefusalWire = Schema.Struct({ status: Schema.String, error: Schema.optionalKey(Schema.String) });

const decodeRefusal = Schema.decodeOption(Schema.fromJsonString(RefusalWire));

const windowNames = new Map([["5h", "5-hour"]]);

const windowOf = (group: GroupWire, bucket: BucketWire): Window => ({
	name: `${windowNames.get(bucket.window) ?? bucket.window} · ${group.name}`,
	percent: (1 - bucket.remaining_fraction) * 100,
	resetsAt: Option.fromNullishOr(bucket.reset_time).pipe(
		Option.flatMap(DateTime.make),
		Option.filter((at) => DateTime.toEpochMillis(at) > 0),
	),
});

const windowsOf = ({ command }: UsageWire): ReadonlyArray<Window> =>
	Arr.flatMap(command.data.groups, (group) => Arr.map(group.buckets, (bucket) => windowOf(group, bucket)));

const lastLine = (why: string) => {
	const lines = Arr.map(Str.split(why, "\n"), Str.trim);

	return Option.getOrElse(Arr.findLast(lines, Str.isNonEmpty), () => "agy usage failed");
};

const failed = (why: string) => AntigravityError.make({ message: lastLine(why) });

const undecodable = (stdout: string) => {
	const refusal = Option.filter(decodeRefusal(stdout), ({ status }) => status !== "SUCCESS");

	const message = Option.match(refusal, {
		onNone: () => "agy usage answered in an unexpected shape",
		onSome: ({ status, error }) => `agy usage answered ${status}: ${error ?? "no error given"}`,
	});

	return AntigravityError.make({ message });
};

export const antigravityUsage: Effect.Effect<
	ReadonlyArray<Window>,
	AntigravityError,
	ChildProcessSpawner.ChildProcessSpawner
> = stdoutOf({ command: ChildProcess.make("agy", ["usage", "--json"], { stdin: Stream.empty }), failed }).pipe(
	Effect.flatMap((stdout) => Effect.mapError(decodeUsage(stdout), () => undecodable(stdout))),
	Effect.map(windowsOf),
);
