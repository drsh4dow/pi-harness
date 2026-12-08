import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export const printOutputOf = ({ dir, id }: { readonly dir: string; readonly id: string }) => `${dir}/${id}.agy.json`;

const InitEvent = Schema.Struct({ event: Schema.Literal("init"), conversation_id: Schema.String });

const ResultEvent = Schema.Struct({
	event: Schema.Literal("result"),
	result: Schema.Struct({
		status: Schema.String,
		response: Schema.String,
		error: Schema.optionalKey(Schema.String),
		denied_actions: Schema.Struct({ display_name: Schema.String }).pipe(Schema.Array, Schema.optionalKey),
	}),
});

type ResultEvent = typeof ResultEvent.Type;

const eventOf = Schema.decodeOption(Schema.fromJsonString(Schema.Union([InitEvent, ResultEvent])));

const eventsOf = (stream: string) => Arr.getSomes(Arr.map(Str.split(stream, "\n"), (line) => eventOf(line)));

export const conversationOf = (stream: string): Option.Option<string> =>
	Arr.findFirst(eventsOf(stream), (event) =>
		event.event === "init" ? Option.some(event.conversation_id) : Option.none(),
	);

export const lastConversation = Effect.fn("lastConversation")(function* (output: string) {
	const fs = yield* FileSystem.FileSystem;

	if (!(yield* fs.exists(output))) {
		return Option.none<string>();
	}

	const stream = yield* fs.readFileString(output);

	return conversationOf(stream);
});

const answerOf = ({ result }: ResultEvent): Result.Result<string, string> => {
	if (result.status !== "SUCCESS") {
		return Result.fail(`agy ended with status ${result.status}: ${result.error ?? "no error given"}`);
	}

	const denied = Arr.map(result.denied_actions ?? [], (action) => action.display_name);

	if (Arr.isReadonlyArrayNonEmpty(denied)) {
		return Result.fail(`agy denied ${Arr.join(denied, ", ")}`);
	}

	if (Str.isEmpty(Str.trim(result.response))) {
		return Result.fail("agy ended with an empty response");
	}

	return Result.succeed(result.response);
};

export const printReplyOf = (stream: string): Result.Result<string, string> =>
	Option.match(
		Arr.findLast(eventsOf(stream), (event) => (event.event === "result" ? Option.some(event) : Option.none())),
		{
			onNone: () => Result.fail("agy ended with no result event"),
			onSome: answerOf,
		},
	);
