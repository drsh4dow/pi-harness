import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import * as Str from "effect/String";

export type Agent = "root" | "owner" | "leaf";

export interface Asked {
	readonly provider: string;
	readonly model: string;
	readonly agent: Agent;
	readonly task: string;
	readonly turn: number;
	readonly last: string;
	readonly system: string;
}

const lines = (texts: ReadonlyArray<string>) => Arr.join(texts, "\n");

const Inner = Schema.Struct({ text: Schema.optional(Schema.String) });

const innerJoined = SchemaTransformation.transform<string, ReadonlyArray<typeof Inner.Type>>({
	decode: (blocks) => lines(Arr.map(blocks, ({ text }) => text ?? "")),
	encode: (text) => [{ text }],
});

const InnerText = Schema.Union([Schema.String, Schema.Array(Inner).pipe(Schema.decodeTo(Schema.String, innerJoined))]);

const Block = Schema.Struct({ text: Schema.optional(Schema.String), content: Schema.optional(InnerText) });

const joined = SchemaTransformation.transform<string, ReadonlyArray<typeof Block.Type>>({
	decode: (blocks) => lines(Arr.map(blocks, ({ text, content }) => text ?? content ?? "")),
	encode: (text) => [{ text }],
});

const Text = Schema.Union([Schema.String, Schema.Array(Block).pipe(Schema.decodeTo(Schema.String, joined))]);

const Message = Schema.Struct({ role: Schema.String, content: Text });

const Request = Schema.Struct({
	model: Schema.String,
	system: Schema.optional(Text),
	messages: Schema.Array(Message),
});

const decodeRequest = Schema.decodeEffect(Schema.fromJsonString(Request));

const agentOf = (system: string): Agent => {
	if (Str.includes("You are a leaf.")(system)) {
		return "leaf";
	}

	return Str.includes("You own one slice")(system) ? "owner" : "root";
};

const contentOf = (message: Option.Option<typeof Message.Type>) =>
	Option.match(message, { onNone: () => "", onSome: ({ content }) => content });

export const askedOf = ({ provider, body }: { readonly provider: string; readonly body: string }) =>
	Effect.map(decodeRequest(body), ({ model, system = "", messages }): Asked => {
		const users = Arr.filter(messages, ({ role }) => role === "user");

		return {
			provider,
			model,
			agent: agentOf(system),
			task: contentOf(Arr.head(users)),
			turn: Arr.filter(messages, ({ role }) => role === "assistant").length,
			last: contentOf(Arr.last(users)),
			system,
		};
	});
