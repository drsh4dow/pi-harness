import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { type AssistantMessage, contentText } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { printOutputOf, printReplyOf } from "#src/client/agy/index.ts";

export { type Appended, appendedLines, sessionFileById } from "./follow.ts";

export { SessionsUnreadable, type Estimate, type SpendRequest, spendSince } from "./spend.ts";

export interface SessionAddress {
	readonly id: string;
	readonly cwd: string;
	readonly dir: string;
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
		readonly readAnswer: (session: SessionAddress) => Effect.Effect<Option.Option<ChildReply>>;
		readonly readAgyAnswer: (session: SessionAddress) => Effect.Effect<ChildReply>;
		readonly branch: (request: BranchRequest) => Effect.Effect<string, SessionUnwritable>;
	}
>()("pi-harness/client/pi/sessions/PiSessions") {}

export class SessionUnwritable extends Schema.TaggedError<SessionUnwritable, { readonly brand: unique symbol }>()(
	"SessionUnwritable",
	{
		source: Schema.String,
		why: Schema.String,
	},
) {}

class SessionUnreadable extends Schema.TaggedError<SessionUnreadable, { readonly brand: unique symbol }>()(
	"SessionUnreadable",
	{
		id: Schema.String,
		why: Schema.String,
	},
) {}

const assistantOf = (message: AgentMessage) => (message.role === "assistant" ? Option.some(message) : Option.none());

const textOf = (message: AssistantMessage) => Option.liftPredicate(contentText(message.content, ""), Str.isNonEmpty);

const replyOf = (messages: ReadonlyArray<AssistantMessage>, file: string): Option.Option<ChildReply> =>
	Option.flatMap(Arr.last(messages), (last) =>
		Match.value(last.stopReason).pipe(
			Match.when("error", () => Option.some(ChildReply.Errored({ why: last.errorMessage ?? "provider error" }))),
			Match.when("aborted", () => Option.none()),
			Match.orElse(() => Option.map(Arr.findLast(messages, textOf), (text) => ChildReply.Answered({ text, file }))),
		),
	);

const assistantMessages = (file: string, dir: string) => {
	const { messages } = SessionManager.open(file, dir).buildSessionProjection();

	return Arr.getSomes(Arr.map(messages, assistantOf));
};

export const stepsFileOf = ({ dir, id }: Pick<SessionAddress, "dir" | "id">) => `${dir}/${id}.steps.md`;

export const answerFileOf = ({ dir, id }: Pick<SessionAddress, "dir" | "id">) => `${dir}/${id}.answer.md`;

const lastReply = ({ cwd, id, dir }: SessionAddress) =>
	Option.flatMap(Option.fromUndefinedOr(SessionManager.findById(cwd, id, dir)), (file) =>
		replyOf(assistantMessages(file, dir), answerFileOf({ dir, id })),
	);

const printedReplyOf = (session: SessionAddress) => (stream: string) =>
	Result.match(printReplyOf(stream), {
		onSuccess: (text) => ChildReply.Answered({ text, file: answerFileOf(session) }),
		onFailure: (why) => ChildReply.Errored({ why }),
	});

const branchOf = ({ source, dir, leaf, note }: BranchRequest) => {
	const manager = SessionManager.open(source, dir);
	const copy = manager.createBranchedSession(leaf);

	if (copy === undefined) {
		throw new Error("pi wrote no session file");
	}

	for (const { customType, content } of Option.toArray(note)) {
		manager.appendCustomMessageEntry(customType, content, true);
	}

	return copy;
};

export const piSessionsLayer = Layer.effect(
	PiSessions,
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;

		const keep = (reply: ChildReply) =>
			ChildReply.$is("Answered")(reply)
				? fs.writeFileString(reply.file, reply.text, { mode: 0o600 }).pipe(Effect.ignore({ log: "Warn" }))
				: Effect.void;

		return PiSessions.of({
			branch: (request) =>
				Effect.try({
					try: () => branchOf(request),
					catch: (cause) => SessionUnwritable.make({ source: request.source, why: String(cause) }),
				}),
			readAnswer: (session) =>
				Effect.try({
					try: () => lastReply(session),
					catch: (cause) => SessionUnreadable.make({ id: session.id, why: String(cause) }),
				}).pipe(
					Effect.tapError(Effect.logWarning),
					Effect.orElseSucceed(Option.none),
					Effect.tap((reply) => Effect.forEach(Option.toArray(reply), keep)),
				),
			readAgyAnswer: (session) => {
				const output = printOutputOf(session);

				return fs.readFileString(output).pipe(
					Effect.map(printedReplyOf(session)),
					Effect.catchTag("PlatformError", ({ reason }) =>
						Effect.succeed(ChildReply.Errored({ why: `cannot read agy's output ${output}: ${reason._tag}` })),
					),
					Effect.tap(keep),
				);
			},
		});
	}),
);
