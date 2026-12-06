import * as Arr from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export interface Call {
	readonly name: string;
	readonly input: Schema.JsonObject;
}

export type Turn = Data.TaggedEnum<{
	Text: { readonly text: string };
	Tools: { readonly calls: ReadonlyArray<Call> };
	Failure: {
		readonly status: number;
		readonly body: Schema.Json;
		readonly headers: Readonly<Record<string, string>>;
	};
}>;

export const Turn = Data.taggedEnum<Turn>();

export interface Usage {
	readonly input: number;
	readonly output: number;
}

export interface Answering {
	readonly id: string;
	readonly model: string;
	readonly usage: Usage;
}

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));

type Event = Schema.JsonObject & { readonly type: string };

const sse = (events: ReadonlyArray<Event>) =>
	Effect.map(
		Effect.forEach(events, (event) =>
			Effect.map(encodeJson(event), (data) => `event: ${event.type}\ndata: ${data}\n\n`),
		),
		Arr.join(""),
	);

const block = (index: number, start: Schema.JsonObject, delta: Schema.JsonObject): ReadonlyArray<Event> => [
	{ type: "content_block_start", index, content_block: start },
	{ type: "content_block_delta", index, delta },
	{ type: "content_block_stop", index },
];

const streamed = ({
	answering: { id, model, usage },
	blocks,
	stop,
}: {
	readonly answering: Answering;
	readonly blocks: ReadonlyArray<Event>;
	readonly stop: "end_turn" | "tool_use";
}) =>
	Effect.map(
		sse([
			{
				type: "message_start",
				message: {
					id: `msg_${id}`,
					type: "message",
					role: "assistant",
					model,
					content: [],
					usage: {
						input_tokens: usage.input,
						output_tokens: 0,
						cache_read_input_tokens: 0,
						cache_creation_input_tokens: 0,
					},
				},
			},
			...blocks,
			{ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: usage.output } },
			{ type: "message_stop" },
		]),
		(text) => new Response(text, { headers: { "content-type": "text/event-stream" } }),
	);

const toolBlocks = (calls: ReadonlyArray<Call>, id: string) =>
	Effect.map(
		Effect.forEach(calls, ({ name, input }, index) =>
			Effect.map(encodeJson(input), (json) =>
				block(
					index,
					{ type: "tool_use", id: `toolu_${id}_${String(index)}`, name, input: {} },
					{ type: "input_json_delta", partial_json: json },
				),
			),
		),
		Arr.flatten,
	);

export const responseOf = ({ turn, answering }: { readonly turn: Turn; readonly answering: Answering }) =>
	Turn.$match(turn, {
		Text: ({ text }) =>
			streamed({
				answering,
				blocks: block(0, { type: "text", text: "" }, { type: "text_delta", text }),
				stop: "end_turn",
			}),
		Tools: ({ calls }) =>
			Effect.flatMap(toolBlocks(calls, answering.id), (blocks) => streamed({ answering, blocks, stop: "tool_use" })),
		Failure: ({ status, body, headers }) => Effect.succeed(Response.json(body, { status, headers })),
	});
