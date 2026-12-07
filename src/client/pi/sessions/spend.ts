import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export interface SpendRequest<Provider extends string = string> {
	readonly root: string;
	readonly providers: ReadonlyArray<Provider>;
	readonly since: DateTime.Utc;
}

export interface Estimate {
	readonly usd: number;
	readonly replies: number;
}

export class SessionsUnreadable extends Schema.TaggedError<SessionsUnreadable, { readonly brand: unique symbol }>()(
	"SessionsUnreadable",
	{
		path: Schema.String,
		why: Schema.String,
	},
) {}

const Usage = Schema.Struct({ cost: Schema.Struct({ total: Schema.Finite }) });

const PricedReply = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("assistant"),
		provider: Schema.String,
		timestamp: Schema.Finite,
		usage: Usage,
	}),
});

const decodeReply = Schema.decodeOption(Schema.fromJsonString(PricedReply));

const unreadable = (path: string) => (cause: unknown) => SessionsUnreadable.make({ path, why: String(cause) });

const isOnOrAfter = (since: DateTime.Utc) => (mtime: Option.Option<Date>) =>
	Option.exists(mtime, (modified) => modified.getTime() >= DateTime.toEpochMillis(since));

const sessionFiles = ({ root, since }: SpendRequest) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const names = yield* Effect.mapError(fs.readDirectory(root, { recursive: true }), unreadable(root));
		const files = Arr.map(Arr.filter(names, Str.endsWith(".jsonl")), (name) => `${root}/${name}`);
		const touched = isOnOrAfter(since);

		return yield* Effect.filter(files, (file) =>
			Effect.mapBoth(fs.stat(file), { onFailure: unreadable(file), onSuccess: ({ mtime }) => touched(mtime) }),
		);
	});

interface Priced {
	readonly provider: string;
	readonly cost: number;
}

const pricedOf = ({ providers, since }: SpendRequest) => {
	const mentions = Arr.map(providers, (provider) => Str.includes(`"provider":"${provider}"`));

	return (line: string): Option.Option<Priced> => {
		const priced = Arr.some(mentions, (mentioned) => mentioned(line)) ? decodeReply(line) : Option.none();

		const counted = Option.filter(priced, ({ message }) => message.timestamp >= DateTime.toEpochMillis(since));

		return Option.map(counted, ({ message }) => ({ provider: message.provider, cost: message.usage.cost.total }));
	};
};

const estimateOf = (replies: ReadonlyArray<Priced>, provider: string): Estimate => {
	const counted = Arr.filter(replies, (reply) => reply.provider === provider);

	return { usd: Arr.reduce(counted, 0, (sum, { cost }) => sum + cost), replies: counted.length };
};

export const spendSince = <Provider extends string>(request: SpendRequest<Provider>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const files = yield* sessionFiles(request);
		const priced = pricedOf(request);

		const read = (file: string) =>
			Effect.mapBoth(fs.readFileString(file), {
				onFailure: unreadable(file),
				onSuccess: (text) => Arr.getSomes(Arr.map(Str.split("\n")(text), priced)),
			});

		const replies = yield* Effect.forEach(files, read, { concurrency: 8 });
		const counted = Arr.flatten(replies);

		return (provider: Provider) => estimateOf(counted, provider);
	});
