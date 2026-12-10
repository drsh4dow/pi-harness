import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { replyListCost } from "#src/client/pi/models/index.ts";

interface RepliesRequest {
	readonly root: string;
	readonly providers: ReadonlyArray<string>;
	readonly since: DateTime.Utc;
	readonly until: DateTime.Utc;
}

interface PricedReply {
	readonly provider: string;
	readonly timestamp: number;
	readonly cost: number;
}

class SessionsUnreadable extends Schema.TaggedError<SessionsUnreadable, { readonly brand: unique symbol }>()(
	"SessionsUnreadable",
	{
		path: Schema.String,
		why: Schema.String,
	},
) {}

const Tokens = Schema.Finite.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0)));

const Usage = Schema.Struct({
	input: Tokens,
	output: Tokens,
	cacheRead: Tokens,
	cacheWrite: Tokens,
	cost: Schema.Struct({ total: Schema.Finite }),
});

const ReplyEntry = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({
		role: Schema.Literal("assistant"),
		provider: Schema.String,
		model: Schema.optionalKey(Schema.String),
		timestamp: Schema.Finite,
		usage: Usage,
	}),
});

const decodeReply = Schema.decodeOption(Schema.fromJsonString(ReplyEntry));

const unreadable = (path: string) => (cause: unknown) => SessionsUnreadable.make({ path, why: String(cause) });

const isOnOrAfter = (since: DateTime.Utc) => (mtime: Option.Option<Date>) =>
	Option.exists(mtime, (modified) => modified.getTime() >= DateTime.toEpochMillis(since));

const sessionFiles = ({ root, since }: RepliesRequest) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const names = yield* Effect.mapError(fs.readDirectory(root, { recursive: true }), unreadable(root));
		const files = Arr.map(Arr.filter(names, Str.endsWith(".jsonl")), (name) => `${root}/${name}`);
		const touched = isOnOrAfter(since);

		return yield* Effect.filter(
			files,
			(file) =>
				Effect.mapBoth(fs.stat(file), { onFailure: unreadable(file), onSuccess: ({ mtime }) => touched(mtime) }),
			{ concurrency: 32 },
		);
	});

const pricedOf = ({ providers, since, until }: RepliesRequest) => {
	const mentions = Arr.map(providers, (provider) => Str.includes(`"provider":"${provider}"`));
	const from = DateTime.toEpochMillis(since);
	const before = DateTime.toEpochMillis(until);

	return (line: string): Option.Option<PricedReply> => {
		const reply = Arr.some(mentions, (mentioned) => mentioned(line)) ? decodeReply(line) : Option.none();

		const counted = Option.filter(
			reply,
			({ message: { provider, timestamp } }) =>
				providers.includes(provider) && timestamp >= from && timestamp < before,
		);

		return Option.map(counted, ({ message }) => ({
			provider: message.provider,
			timestamp: message.timestamp,
			cost: replyListCost(message),
		}));
	};
};

export const repliesBetween = (request: RepliesRequest) =>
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

		return Arr.flatten(replies);
	});
