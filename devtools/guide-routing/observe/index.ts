import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { Call, Row, Run } from "#devtools/guide-routing/contract.ts";
import { type Guides, identify } from "./reads.ts";

export { guidesIn, identify } from "./reads.ts";

export { injection, offers, routing } from "./routing.ts";

const isRecord = Schema.is(Schema.JsonObject);
const isList = Schema.is(Schema.Array(Schema.JsonObject));

const text = (row: Row, key = "content") => {
	const content = row[key];

	if (Predicate.isString(content)) {
		return content;
	}

	if (!isList(content)) {
		return "";
	}

	const blocks = Arr.flatMap(content, (block) => {
		const { type, text: value } = block;

		return (type === "text" || type === "input_text") && Predicate.isString(value) ? [value] : [];
	});

	return Arr.join(blocks, "\n");
};

const wire = (request: Row) => {
	const messages = request["input"] ?? request["messages"];
	const system = [text(request, "system"), text(request, "instructions")];
	const user: Array<string> = [];

	if (isList(messages)) {
		for (const message of messages) {
			const { role } = message;

			if (role === "developer" || role === "system") {
				system.push(text(message));
			} else if (role === "user") {
				user.push(text(message));
			}
		}
	}

	return { head: Arr.join(Arr.filter(system, Str.isNonEmpty), "\n"), user: Arr.join(user, "\n") };
};

const start = Schema.is(
	Schema.Struct({
		type: Schema.Literal("tool_execution_start"),
		toolCallId: Schema.String,
		toolName: Schema.String,
		args: Schema.JsonObject,
	}),
);

const End = Schema.Struct({
	type: Schema.Literal("tool_execution_end"),
	toolCallId: Schema.String,
	toolName: Schema.String,
	result: Schema.JsonObject,
	isError: Schema.optionalKey(Schema.Boolean),
});

const end = Schema.is(End);

const finish = (call: Call, { result, isError }: typeof End.Type, guides: Guides) => {
	const { structuredContent: structured } = result;
	const status = isRecord(structured) ? structured["exit_code"] : undefined;

	call.paired = true;
	call.result = text(result);
	call.error = isError === true || result["isError"] === true;

	if (call.name === "bash" && Predicate.isNotNullish(status)) {
		call.error ||= status !== 0;

		if (Predicate.isNumber(status)) {
			call.exit = status;
		}
	}

	call.reads = identify(guides, call);
};

interface Turn {
	readonly events: ReadonlyArray<Row>;
	readonly guides: Guides;
	readonly turn: number;
}

export const observe: {
	(input: Turn): (run: Run) => Row;
	(run: Run, input: Turn): Row;
} = Function.dual(2, (run: Run, { events, guides, turn }: Turn): Row => {
	const [first] = run.requests;

	if (first !== undefined) {
		const { head, user } = wire(first);

		run.head = head;
		run.user = user;
	}

	let started = false;
	let assistant: Row = {};
	const pending = new Map<string, Call>();

	for (const event of events) {
		const { message } = event;

		if (event["type"] === "message_end" && isRecord(message)) {
			if (message["role"] === "user") {
				started = true;
			} else if (started && message["role"] === "assistant") {
				assistant = message;
			}
		} else if (started && start(event)) {
			const call: Call = {
				name: event.toolName,
				args: event.args,
				id: event.toolCallId,
				turn,
				nested: Boolean(event["parentToolCallId"]),
				paired: false,
				error: true,
				result: "",
				reads: [],
			};

			run.calls.push(call);
			pending.set(call.id, call);
		} else if (started && end(event)) {
			const call = pending.get(event.toolCallId);
			pending.delete(event.toolCallId);

			if (call !== undefined && call.name === event.toolName) {
				finish(call, event, guides);

				for (const key of call.reads) {
					run.reads.add(key);
				}
			}
		}
	}

	run.reply = text(assistant);
	run.replies.push(run.reply);

	return assistant;
});
