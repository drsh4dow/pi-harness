import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Run, type Session, type Sessions, delegatesStarted, jobsSettled } from "#devtools/driver/index.ts";

export interface Launch {
	readonly name: string;
	readonly handle: string;
	readonly session: Session;
	readonly logFile: string;
	readonly status: string;
	readonly text: string;
}

export const launchesIn = ({
	parent,
	delegates,
}: {
	readonly parent: Session;
	readonly delegates: ReadonlyArray<Session>;
}): ReadonlyArray<Launch> => {
	const settled = jobsSettled(parent.entries);

	return Arr.getSomes(
		Arr.map(delegatesStarted(parent.entries), ({ data }) =>
			Option.all({
				done: Arr.findFirst(settled, (job) => job.data.handle === data.handle),
				session: Arr.findFirst(delegates, ({ id }) => id === data.child_session_id),
			}).pipe(
				Option.map(({ done, session }) => ({
					name: data.name,
					handle: data.handle,
					session,
					logFile: `${Str.replace(/\/[^/]*$/u, "")(session.file)}/${session.id}.agy.log`,
					status: done.data.outcome.status,
					text: done.data.outcome.text ?? "",
				})),
			),
		),
	);
};

const launchesOf = ({ root, delegates }: Sessions): ReadonlyArray<Launch> => launchesIn({ parent: root, delegates });

export const named = (name: string) => (launches: ReadonlyArray<Launch>) =>
	Arr.filter(launches, (launch) => launch.name === name);

export const settledAll = Effect.fn("settledAll")(function* (run: Run, wanted: Readonly<Record<string, number>>) {
	return yield* run.waitFor(`settles of ${Arr.join(Rec.keys(wanted), ", ")}`, "15 minutes", (sessions) => {
		const launches = launchesOf(sessions);
		const counted = Arr.every(Rec.toEntries(wanted), ([name, count]) => named(name)(launches).length >= count);

		return counted ? Option.some(launches) : Option.none();
	});
});

export const only = (name: string) => (launches: ReadonlyArray<Launch>) =>
	Option.getOrThrowWith(Arr.head(named(name)(launches)), () => new Error(`no settled launch of ${name}`));

const Assistant = Schema.Struct({
	type: Schema.Literal("message"),
	message: Schema.Struct({ role: Schema.Literal("assistant"), provider: Schema.String, model: Schema.String }),
});

const decodeAssistant = Schema.decodeUnknownOption(Assistant);

export const modelsOf = ({ session }: Pick<Launch, "session">) => {
	const replies = Arr.getSomes(Arr.map(session.entries, (entry) => decodeAssistant(entry)));

	return Arr.dedupe(Arr.map(replies, ({ message }) => `${message.provider}/${message.model}`));
};
