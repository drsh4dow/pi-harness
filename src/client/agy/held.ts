import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import * as Str from "effect/String";

export interface Conversation {
	readonly cacheHome: string;
	readonly conversationId: string;
}

const variable = (env: Readonly<Record<string, string | undefined>>, name: string) =>
	Option.liftPredicate(env[name] ?? "", Str.isNonEmpty);

export const cacheHomeOf = (env: Readonly<Record<string, string | undefined>>): Option.Option<string> =>
	Option.orElse(variable(env, "XDG_CACHE_HOME"), () => Option.map(variable(env, "HOME"), (home) => `${home}/.cache`));

const markerName = (event: string) => Str.replaceAll(".", "%2E")(encodeURIComponent(event));

const heldFolder = ({ cacheHome, conversationId }: Conversation) => `${cacheHome}/pi-agent/agy/${conversationId}/held`;

export const heldEvents = (
	conversation: Conversation,
): Effect.Effect<ReadonlySet<string>, PlatformError.PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		const names = yield* fs
			.readDirectory(heldFolder(conversation))
			.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])));

		return new Set(Arr.map(names, decodeURIComponent));
	});

export const claimHeld = ({
	conversation,
	events,
}: {
	readonly conversation: Conversation;
	readonly events: ReadonlyArray<string>;
}): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = heldFolder(conversation);

		yield* fs.makeDirectory(folder, { recursive: true });

		const claimed = yield* Effect.forEach(events, (event) =>
			fs.writeFileString(`${folder}/${markerName(event)}`, "", { flag: "wx" }).pipe(
				Effect.as(Option.some(event)),
				Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.succeedNone),
			),
		);

		return Arr.getSomes(claimed);
	});
