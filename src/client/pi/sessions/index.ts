import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";

export { appendedLines, sessionFileById } from "./follow.ts";

export { repliesBetween } from "./spend.ts";

export interface SessionAddress {
	readonly id: string;
	readonly cwd: string;
	readonly dir: string;
	readonly previousEntries?: number;
}

export type ChildReply = Data.TaggedEnum<{
	Answered: { readonly text: string; readonly file: string };
	Errored: { readonly why: string };
}>;

export const ChildReply = Data.taggedEnum<ChildReply>();

export interface BranchRequest {
	readonly source: string;
	readonly dir: string;
	readonly leaf: string;
	readonly note: Option.Option<{ readonly customType: string; readonly content: string }>;
}

export class PiSessions extends Context.Service<
	PiSessions,
	{
		readonly forContinuation: (session: SessionAddress) => Effect.Effect<SessionAddress, SessionUnreadable>;
		readonly readAnswer: (session: SessionAddress) => Effect.Effect<Option.Option<ChildReply>>;
		readonly branch: (request: BranchRequest) => Effect.Effect<string, SessionUnwritable>;
	}
>()("pi-harness/client/pi/sessions/PiSessions") {}

export class SessionUnreadable extends Schema.TaggedError<SessionUnreadable, { readonly brand: unique symbol }>()(
	"SessionUnreadable",
	{
		id: Schema.String,
		why: Schema.String,
	},
) {}

export class SessionUnwritable extends Schema.TaggedError<SessionUnwritable, { readonly brand: unique symbol }>()(
	"SessionUnwritable",
	{
		source: Schema.String,
		why: Schema.String,
	},
) {}
