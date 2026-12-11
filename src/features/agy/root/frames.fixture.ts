import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Run } from "#devtools/driver/index.ts";
import { type Spawn, readLines, spawnsOf } from "#src/features/agy/agy.fixture.ts";

export const sh = Effect.fn("sh")(function* (run: Run, script: string) {
	const { output } = yield* run.exec(["sh", "-c", script]);

	return Str.trim(output);
});

const isRootAcp = ({ args }: Spawn) => Str.startsWith("acp ")(args) && Str.includes("--agent pi-root ")(args);

export const rootAcps = (run: Run) => Effect.map(spawnsOf(run), Arr.filter(isRootAcp));

const sockPrefix = "PI_OWNED_WORK_SOCK=";

export const socketOf = ({ env }: Spawn) =>
	Option.map(Arr.findFirst(env, Str.startsWith(sockPrefix)), Str.slice(sockPrefix.length));

const Frame = Schema.Struct({ method: Schema.String });

const decodeFrame = Schema.decodeUnknownOption(Schema.fromJsonString(Frame));

const isMethod = (method: string) => (line: string) =>
	Option.exists(decodeFrame(line), (frame) => frame.method === method);

export const sentCount = (method: string) => (spawns: ReadonlyArray<Spawn>) =>
	Arr.filter(
		Arr.flatMap(spawns, ({ sent }) => sent),
		isMethod(method),
	).length;

const PromptPart = Schema.Struct({ type: Schema.String, text: Schema.optionalKey(Schema.String) });

const PromptFrame = Schema.Struct({
	method: Schema.Literal("session/prompt"),
	params: Schema.Struct({ prompt: Schema.Array(PromptPart) }),
});

const decodePrompt = Schema.decodeUnknownOption(Schema.fromJsonString(PromptFrame));

const textOf = ({ params }: typeof PromptFrame.Type) => {
	const texts = Arr.getSomes(Arr.map(params.prompt, ({ text }) => Option.fromUndefinedOr(text)));

	return Arr.join(texts, "\n");
};

export const promptTexts = (spawns: ReadonlyArray<Spawn>) => {
	const sent = Arr.flatMap(spawns, (spawn) => spawn.sent);

	return Arr.map(Arr.getSomes(Arr.map(sent, (line) => decodePrompt(line))), textOf);
};

const FailedTool = Schema.Struct({
	sessionUpdate: Schema.Literal("tool_call_update"),
	status: Schema.Literal("failed"),
	name: Schema.String,
	rawInput: Schema.Record(Schema.String, Schema.Unknown),
	rawOutput: Schema.String,
});

const FailedUpdate = Schema.Struct({
	method: Schema.Literal("session/update"),
	params: Schema.Struct({ update: FailedTool }),
});

const decodeFailed = Schema.decodeUnknownOption(Schema.fromJsonString(FailedUpdate));

export const failedTools = (spawns: ReadonlyArray<Spawn>) => {
	const received = Arr.flatMap(spawns, (spawn) => spawn.received);

	return Arr.map(Arr.getSomes(Arr.map(received, (line) => decodeFailed(line))), ({ params }) => params.update);
};

const runFolderOf = (run: Run) => Str.slice(0, -"/home".length)(run.home);

const AppendedEntry = Schema.Struct({ type: Schema.String, customType: Schema.optionalKey(Schema.String) });

const RpcRecord = Schema.Struct({
	type: Schema.String,
	entry: Schema.optionalKey(AppendedEntry),
	message: Schema.optionalKey(Schema.Struct({ role: Schema.String })),
});

const decodeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(RpcRecord));

export interface Rpc {
	readonly line: string;
	readonly record: typeof RpcRecord.Type;
}

export const rpcRecords = Effect.fn("rpcRecords")(function* (run: Run) {
	const lines = yield* readLines(`${runFolderOf(run)}/root.out.jsonl`);

	return Arr.getSomes(Arr.map(lines, (line) => Option.map(decodeRecord(line), (record): Rpc => ({ line, record }))));
});

export const settledCount = (records: ReadonlyArray<Rpc>) =>
	Arr.filter(records, ({ record }) => record.type === "agent_settled").length;

const lastOf = (records: ReadonlyArray<Rpc>, type: string) =>
	Option.getOrElse(
		Arr.findLastIndex(records, ({ record }) => record.type === type),
		() => -1,
	);

const isWake = (name: string) => (rpc: Rpc) =>
	Str.includes(name)(rpc.line) &&
	((rpc.record.type === "entry_appended" && rpc.record.entry?.type === "custom_message") ||
		(rpc.record.type === "message_start" && rpc.record.message?.role === "custom"));

const viaOf = ({ record }: Rpc) => (record.type === "entry_appended" ? "agent_before_settle" : "idle follow-up");

export const deliveryOf = (name: string) => (records: ReadonlyArray<Rpc>) =>
	Option.flatMap(Arr.findFirstIndex(records, isWake(name)), (index) =>
		Option.map(Arr.get(records, index), (rpc) => ({
			via: viaOf(rpc),
			settledBefore: settledCount(Arr.take(records, index)),
		})),
	);

export const settledAfterWake = (name: string) => (records: ReadonlyArray<Rpc>) =>
	lastOf(records, "agent_settled") > lastOf(records, "agent_start") &&
	Option.exists(Arr.findFirstIndex(records, isWake(name)), (index) => lastOf(records, "agent_settled") > index);
