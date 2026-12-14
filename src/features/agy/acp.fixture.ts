import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Run } from "#devtools/driver/index.ts";
import { type Spawn, geminiDirOfRun, readLines } from "./agy.fixture.ts";

const Request = Schema.Struct({
	method: Schema.String,
	params: Schema.Struct({ sessionId: Schema.optionalKey(Schema.String) }),
});

const decodeRequest = Schema.decodeUnknownOption(Schema.fromJsonString(Request));

const Opened = Schema.Struct({ result: Schema.Struct({ sessionId: Schema.String }) });

const decodeOpened = Schema.decodeUnknownOption(Schema.fromJsonString(Opened));

export interface Conversation {
	readonly methods: ReadonlyArray<string>;
	readonly opened: ReadonlyArray<string>;
	readonly loaded: ReadonlyArray<string>;
}

export const conversationOf = ({ sent, received }: Spawn): Conversation => {
	const requests = Arr.getSomes(Arr.map(sent, (line) => decodeRequest(line)));

	return {
		methods: Arr.map(requests, ({ method }) => method),
		opened: Arr.map(Arr.getSomes(Arr.map(received, (line) => decodeOpened(line))), ({ result }) => result.sessionId),
		loaded: Arr.flatMap(requests, ({ method, params }) =>
			method === "session/load" && params.sessionId !== undefined ? [params.sessionId] : [],
		),
	};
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

export const failedTools = ({ received }: Spawn) =>
	Arr.map(Arr.getSomes(Arr.map(received, (line) => decodeFailed(line))), ({ params }) => params.update);

const ToolCall = Schema.Struct({ name: Schema.String, args: Schema.Record(Schema.String, Schema.Unknown) });

const Row = Schema.Struct({
	type: Schema.String,
	content: Schema.optionalKey(Schema.String),
	tool_calls: ToolCall.pipe(Schema.Array, Schema.optionalKey),
});

const decodeRow = Schema.decodeUnknownOption(Schema.fromJsonString(Row));

type ToolCall = typeof ToolCall.Type;

export const transcriptOf = Effect.fn("transcriptOf")(function* (run: Run, conversation: string) {
	const file = `${geminiDirOfRun(run)}/antigravity-cli/brain/${conversation}/.system_generated/logs/transcript_full.jsonl`;
	const lines = yield* readLines(file);
	const rows = Arr.getSomes(Arr.map(lines, (line) => decodeRow(line)));

	return {
		file,
		user: Arr.flatMap(rows, ({ type, content }) => (type === "USER_INPUT" && content !== undefined ? [content] : [])),
		system: Arr.flatMap(rows, ({ type, content }) =>
			type === "SYSTEM_MESSAGE" && content !== undefined ? [content] : [],
		),
		toolCalls: Arr.flatMap(rows, ({ tool_calls: calls = [] }) => calls),
	};
});

const Edit = Schema.Struct({ Target: Schema.String, Replacement: Schema.String });

const decodeSingle = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String, ...Edit.fields }));

const decodeMulti = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String, Edits: Schema.Array(Edit) }));

const decodePath = Schema.decodeUnknownOption(Schema.Struct({ Path: Schema.String }));

const decodeCommand = Schema.decodeUnknownOption(Schema.Struct({ CommandLine: Schema.String }));

const onPath = (args: ToolCall["args"], file: string) =>
	Option.exists(decodePath(args), ({ Path }) => Str.endsWith(`/${file}`)(Path));

export const toolUses = ({
	calls,
	file,
	guide,
}: {
	readonly calls: ReadonlyArray<ToolCall>;
	readonly file: string;
	readonly guide: string;
}) => {
	const named = (name: string) => Arr.filter(calls, (call) => call.name === name);

	return {
		write: Arr.some(named("write_file"), ({ args }) => onPath(args, file)),
		singleEdit: Arr.some(
			named("edit_file"),
			({ args }) => onPath(args, file) && Option.isSome(decodeSingle(args)) && Option.isNone(decodeMulti(args)),
		),
		multiEdit: Arr.some(named("edit_file"), ({ args }) =>
			Option.exists(decodeMulti(args), ({ Path, Edits }) => Str.endsWith(`/${file}`)(Path) && Edits.length === 2),
		),
		read: Arr.some(named("read_file"), ({ args }) => onPath(args, guide)),
		run: Arr.some(named("run_command"), ({ args }) =>
			Option.exists(decodeCommand(args), ({ CommandLine }) => Str.includes("writer-ran")(CommandLine)),
		),
	};
};
