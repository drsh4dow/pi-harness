import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Run } from "#devtools/driver/index.ts";
import { entryKind } from "#src/features/owned-work/index.ts";
import { rpcOut } from "./agy.fixture.ts";

const AppendedEntry = Schema.Struct({ type: Schema.String, customType: Schema.optionalKey(Schema.String) });

const RpcRecord = Schema.Struct({
	type: Schema.String,
	entry: Schema.optionalKey(AppendedEntry),
	message: Schema.optionalKey(Schema.Struct({ role: Schema.String })),
});

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(RpcRecord));

interface Rpc {
	readonly line: string;
	readonly record: typeof RpcRecord.Type;
}

export const rpcRecords = (run: Run) =>
	Effect.map(rpcOut(run), (lines) =>
		Arr.getSomes(Arr.map(lines, (line) => Option.map(decodeRecord(line), (record): Rpc => ({ line, record })))),
	);

const settledCount = (records: ReadonlyArray<Rpc>) =>
	Arr.filter(records, ({ record }) => record.type === "agent_settled").length;

const lastOf = (records: ReadonlyArray<Rpc>, type: string) =>
	Option.getOrElse(
		Arr.findLastIndex(records, ({ record }) => record.type === type),
		() => -1,
	);

const isIdle = (records: ReadonlyArray<Rpc>) => lastOf(records, "agent_settled") > lastOf(records, "agent_start");

const isWake = (name: string) => (rpc: Rpc) =>
	Str.includes(name)(rpc.line) &&
	((rpc.record.type === "entry_appended" &&
		rpc.record.entry?.type === "custom_message" &&
		rpc.record.entry.customType === entryKind) ||
		(rpc.record.type === "message_start" && rpc.record.message?.role === "custom"));

const viaOf = ({ record }: Rpc) => (record.type === "entry_appended" ? "agent_before_settle" : "idle follow-up");

interface WakeIn {
	readonly records: ReadonlyArray<Rpc>;
	readonly name: string;
}

export const deliveryOf = ({ records, name }: WakeIn) =>
	Option.flatMap(Arr.findFirstIndex(records, isWake(name)), (index) =>
		Option.map(Arr.get(records, index), (rpc) => ({
			via: viaOf(rpc),
			settledBefore: settledCount(Arr.take(records, index)),
		})),
	);

export const settledAfter = ({ records, name }: WakeIn) =>
	isIdle(records) &&
	Option.exists(Arr.findFirstIndex(records, isWake(name)), (index) => lastOf(records, "agent_settled") > index);

export const settledSoFar = (run: Run) => Effect.map(rpcRecords(run), settledCount);
