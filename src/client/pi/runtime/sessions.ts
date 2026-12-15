import { type AssistantMessage, contentText } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { writeAtomic } from "#src/client/files/index.ts";
import {
	type BranchRequest,
	ChildReply,
	PiSessions,
	type SessionAddress,
	SessionUnreadable,
	SessionUnwritable,
} from "#src/client/pi/sessions/index.ts";

const textOf = (message: AssistantMessage) => Option.liftPredicate(contentText(message.content, ""), Str.isNonEmpty);

const replyOf = (messages: ReadonlyArray<AssistantMessage>, file: string): Option.Option<ChildReply> =>
	Option.flatMap(Arr.last(messages), (last) =>
		Match.value(last.stopReason).pipe(
			Match.when("error", () => Option.some(ChildReply.Errored({ why: last.errorMessage ?? "provider error" }))),
			Match.when("aborted", () => Option.none()),
			Match.orElse(() => Option.map(Arr.findLast(messages, textOf), (text) => ChildReply.Answered({ text, file }))),
		),
	);

const readSession = <Value>({ cwd, id, dir }: SessionAddress, read: (session: SessionManager | undefined) => Value) =>
	Effect.try({
		try: () => {
			const file = SessionManager.findById(cwd, id, dir);

			return read(file === undefined ? undefined : SessionManager.open(file, dir));
		},
		catch: (cause) => SessionUnreadable.make({ id, why: String(cause) }),
	});

const currentMessages = (session: SessionManager, previousEntries?: number) => {
	const projection = session.buildSessionProjection();

	if (previousEntries === undefined) {
		return projection.messages;
	}

	const appended = Arr.drop(session.getEntries(), previousEntries);
	const run = Arr.dropWhile(appended, (entry) => entry.type !== "message" || entry.message.role !== "user");
	const current = new Set(Arr.map(run, (entry) => entry.id));

	return Arr.flatMap(projection.entries, (entry) => (current.has(entry.sourceEntry.id) ? entry.messages : []));
};

const lastReply = ({ dir, id, previousEntries }: SessionAddress, session: SessionManager) => {
	const replies = Arr.filter(currentMessages(session, previousEntries), (message) => message.role === "assistant");

	return replyOf(replies, `${dir}/${id}.answer.md`);
};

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

		const keep = Effect.fnUntraced(function* (reply: ChildReply) {
			if (!ChildReply.$is("Answered")(reply)) {
				return;
			}

			yield* writeAtomic({ path: reply.file, text: reply.text, mode: 0o600 }).pipe(
				Effect.provideService(FileSystem.FileSystem, fs),
				Effect.ignore({ log: "Warn" }),
			);
		});

		return PiSessions.of({
			branch: (request) =>
				Effect.try({
					try: () => branchOf(request),
					catch: (cause) => SessionUnwritable.make({ source: request.source, why: String(cause) }),
				}),
			forContinuation: (session) =>
				readSession(session, (manager) => ({ ...session, previousEntries: manager?.getEntries().length ?? 0 })),
			readAnswer: (session) =>
				readSession(session, (manager) =>
					manager === undefined ? Option.none() : lastReply(session, manager),
				).pipe(
					Effect.tapError(Effect.logWarning),
					Effect.orElseSucceed(Option.none),
					Effect.tap((reply) => reply.pipe(Option.toArray, Effect.forEach(keep))),
				),
		});
	}),
);
